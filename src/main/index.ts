import {
  app,
  screen,
  shell,
  BrowserWindow,
  session,
  ipcMain,
  dialog,
  Menu,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type WebContents,
} from 'electron'
import { join } from 'path'
import { promises as fs, readFileSync } from 'fs'
import packageJson from '../../package.json'
import { ProviderRegistry } from './registry'
import { ViewManager } from './viewManager'
import { isQuickSwitcherInput, providerShortcutIndex } from './shortcuts'
import { SettingsManager } from './settings'
import {
  getDonationAppealPath,
  getGlaiaDocumentsDir,
  getLogPath,
  getProviderCatalogPath,
  getSettingsPath,
  getUpdateReminderPath,
} from './appPaths'
import { assistantLaunch, installAssistantServer, ownAppImage } from './assistantServer'
import { takeOpenRequest, watchDataFolder } from './dataFolder'
import { JsonStateStore } from './jsonStateStore'
import {
  answerAppeal,
  appealNow,
  countProviderOpen,
  defaultAppealState,
  donationUrl,
  normalizeAppealState,
} from './donationAppeal'
import {
  RELEASES_URL,
  decideUpdateReminder,
  defaultUpdateState,
  normalizeUpdateState,
  updateChannel,
} from './updateReminder'
import {
  configureFileLogging,
  createLogger,
  getLogFilePath,
  readLogSnapshot,
  rootLogger,
} from './logger'
import {
  AppSettingsSchema,
  GUI_ZOOM_FACTORS,
  IpcChannels,
  type AppSettings,
} from '../shared/contracts'
import { LOG_IPC_CHANNEL, type LogRecord, type LogLevel } from '../shared/logger'

const log = rootLogger.child('main')
const registry = new ProviderRegistry(
  getProviderCatalogPath(),
  join(app.getPath('userData'), 'providers.catalog.json')
)
const settingsManager = new SettingsManager()
const donationStore = new JsonStateStore(getDonationAppealPath(), normalizeAppealState, defaultAppealState)
const updateStore = new JsonStateStore(getUpdateReminderPath(), normalizeUpdateState, defaultUpdateState)
/** One notice per startup: when the donation appeal shows, the update reminder waits. */
let donationAppealShown = false
let mainWindow: BrowserWindow | null = null
let splashWindow: BrowserWindow | null = null
let viewManager: ViewManager | null = null

const isDev = !app.isPackaged
const appVersion = packageJson.version

type Locale = AppSettings['locale']

const mainMessages: Record<Locale, Record<string, string>> = {
  it: {
    exportTitle: 'Esporta catalogo provider',
    importTitle: 'Importa catalogo provider',
    invalidCatalog: 'File catalogo non valido',
    bugMailBody:
      'Descrivi qui il problema riscontrato, i passaggi per riprodurlo e cosa ti aspettavi succedesse.',
    bugMailLogUnavailable: 'Log non disponibile.',
    menuEdit: 'Modifica',
    menuUndo: 'Annulla',
    menuRedo: 'Ripeti',
    menuCut: 'Taglia',
    menuCopy: 'Copia',
    menuPaste: 'Incolla',
    menuSelectAll: 'Seleziona tutto',
    menuSwitchFocus: 'Passa tra interfaccia e provider',
    menuQuickSwitcher: 'Passa a un provider…',
  },
  en: {
    exportTitle: 'Export provider catalog',
    importTitle: 'Import provider catalog',
    invalidCatalog: 'Invalid catalog file',
    bugMailBody:
      'Describe the issue, the steps to reproduce it, and what you expected to happen.',
    bugMailLogUnavailable: 'Log unavailable.',
    menuEdit: 'Edit',
    menuUndo: 'Undo',
    menuRedo: 'Redo',
    menuCut: 'Cut',
    menuCopy: 'Copy',
    menuPaste: 'Paste',
    menuSelectAll: 'Select All',
    menuSwitchFocus: 'Switch between interface and provider',
    menuQuickSwitcher: 'Go to a provider…',
  },
}

function mainT(key: keyof (typeof mainMessages)['it']): string {
  const locale = settingsManager.get().locale
  return mainMessages[locale]?.[key] ?? mainMessages.it[key]!
}

function getWindowIcon(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'assets', 'icon.png')
  }
  return join(__dirname, '../../build/icon.png')
}

function getSplashIconDataUrl(): string {
  const iconBuffer = readFileSync(getWindowIcon())
  return `data:image/png;base64,${iconBuffer.toString('base64')}`
}

function createSplashWindow(): void {
  const splash = new BrowserWindow({
    width: 420,
    height: 260,
    show: false,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    backgroundColor: '#0c0d10',
    icon: getWindowIcon(),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  splashWindow = splash
  splash.on('closed', () => {
    if (splashWindow === splash) splashWindow = null
  })

  const html = `<!doctype html>
<html lang="${settingsManager.get().locale}">
<head>
<meta charset="utf-8">
<style>
html,body{margin:0;width:100%;height:100%;background:#0c0d10;color:#f4f4f5;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{display:grid;place-items:center}
.splash{display:flex;flex-direction:column;align-items:center;gap:18px}
.mark{width:76px;height:76px;border-radius:18px;display:block;object-fit:cover;box-shadow:0 18px 48px rgba(37,99,235,.32)}
.title{font-size:28px;font-weight:750}
.bar{width:180px;height:4px;border-radius:999px;background:#26272e;overflow:hidden}
.bar::before{content:"";display:block;width:40%;height:100%;background:#60a5fa;border-radius:inherit;animation:load 1.1s ease-in-out infinite}
@keyframes load{0%{transform:translateX(-100%)}100%{transform:translateX(280%)}}
@media (prefers-reduced-motion: reduce){.bar::before{animation:none;width:100%}}
</style>
</head>
<body><main class="splash" aria-label="Glaia"><img class="mark" src="${getSplashIconDataUrl()}" alt="Glaia icon" /><div class="title">Glaia</div><div class="bar"></div></main></body>
</html>`

  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    .then(() => {
      if (!splash.isDestroyed()) splash.show()
    })
    .catch((err) => log.warn('splash load failed', { error: String(err) }))
}

function closeSplashWindow(): void {
  if (!splashWindow || splashWindow.isDestroyed()) return
  splashWindow.close()
  splashWindow = null
}

function buildBugReportMailto(): string {
  const logPath = getLogFilePath()
  const logText = readLogSnapshot()
  const logSection = logText || mainT('bugMailLogUnavailable')
  const body = [
    mainT('bugMailBody'),
    '',
    '---',
    `Glaia version: ${appVersion}`,
    `Platform: ${process.platform} ${process.arch}`,
    `Electron: ${process.versions.electron}`,
    logPath ? `Log file: ${logPath}` : 'Log file: unavailable',
    '---',
    '',
    logSection,
  ].join('\n')
  const params = new URLSearchParams({
    subject: '[GLAIA BUG]',
    body,
  })
  return `mailto:commercial.lorenzodm@gmail.com?${params.toString()}`
}

function buildApplicationMenu(): void {
  const editSubmenu: MenuItemConstructorOptions[] = [
    { label: mainT('menuUndo'), role: 'undo' },
    { label: mainT('menuRedo'), role: 'redo' },
    { type: 'separator' },
    { label: mainT('menuCut'), role: 'cut' },
    { label: mainT('menuCopy'), role: 'copy' },
    { label: mainT('menuPaste'), role: 'paste' },
    { type: 'separator' },
    { label: mainT('menuSelectAll'), role: 'selectAll' },
  ]

  // Preserve Electron's default menu structure (File/View/Window via roles) so
  // no default accelerators are lost, and only override Edit with a localized
  // submenu that guarantees copy/paste reach the provider WebContentsView.
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? ([{ role: 'appMenu' }] as MenuItemConstructorOptions[])
      : []),
    { role: 'fileMenu' },
    { label: mainT('menuEdit'), submenu: editSubmenu },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]

  const view = template.find((item) => item.role === 'viewMenu')!
  view.submenu = [
    { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' },
    { type: 'separator' },
    { label: 'Zoom 100%', accelerator: 'CommandOrControl+0', click: () => { void updateSettings({ zoomFactor: 1 }) } },
    { label: 'Zoom +', accelerator: 'CommandOrControl+Plus', click: () => { void stepZoom(1) } },
    // Ctrl+= zooms in without Shift on US-style layouts.
    { label: 'Zoom +', accelerator: 'CommandOrControl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => { void stepZoom(1) } },
    { label: 'Zoom −', accelerator: 'CommandOrControl+-', click: () => { void stepZoom(-1) } },
    { type: 'separator' },
    { label: mainT('menuSwitchFocus'), accelerator: 'F6', click: () => viewManager?.toggleFocus() },
    // The key itself is handled in before-input-event (createMainWindow); the
    // menu only shows it.
    { label: mainT('menuQuickSwitcher'), accelerator: 'CommandOrControl+K', registerAccelerator: false, click: () => toggleQuickSwitcher() },
    { type: 'separator' }, { role: 'togglefullscreen' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function toggleQuickSwitcher(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.focus()
  mainWindow.webContents.send(IpcChannels.QuickSwitcherToggle)
}

async function stepZoom(direction: number): Promise<void> {
  const index = GUI_ZOOM_FACTORS.indexOf(settingsManager.get().zoomFactor)
  const next = GUI_ZOOM_FACTORS[Math.max(0, Math.min(GUI_ZOOM_FACTORS.length - 1, index + direction))]!
  await updateSettings({ zoomFactor: next })
}

async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const updated = await settingsManager.update(patch)
  mainWindow?.webContents.setZoomFactor(updated.zoomFactor)
  viewManager?.refreshZoom()
  mainWindow?.webContents.send(IpcChannels.SettingsChanged, updated)
  return updated

}

function attachWebContentsLogging(wc: WebContents, scope: string): void {
  const wcLog = createLogger(scope)

  wc.on('console-message', (_event, level, message, line, sourceId) => {
    const mapping: Record<number, LogLevel> = {
      0: 'debug',
      1: 'info',
      2: 'warn',
      3: 'error',
    }
    const lvl: LogLevel = mapping[level] ?? 'info'
    wcLog[lvl](`console: ${message}`, { line, source: sourceId })
  })

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return
    wcLog.error(`load failed (${errorCode})`, { errorDescription, url: validatedURL })
  })

  wc.on('render-process-gone', (_event, details) => {
    wcLog.error('render process gone', details)
  })

  wc.on('unresponsive', () => wcLog.warn('renderer unresponsive'))
  wc.on('responsive', () => wcLog.info('renderer responsive again'))
  wc.on('preload-error', (_event, preloadPath, error) => {
    wcLog.error('preload error', { preloadPath, error: String(error) })
  })
  wc.on('did-finish-load', () => wcLog.debug('did-finish-load'))
}

async function createWindow(): Promise<void> {
  log.info('creating main window', {
    dev: isDev,
    rendererUrl: process.env['ELECTRON_RENDERER_URL'] ?? '(file)',
  })

  const window = new BrowserWindow({
    width: Math.min(1280, screen.getPrimaryDisplay().workArea.width),
    height: Math.min(820, screen.getPrimaryDisplay().workArea.height),
    minWidth: 720,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#1e1e1e',
    icon: getWindowIcon(),
    webPreferences: {
      zoomFactor: settingsManager.get().zoomFactor,
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  })

  mainWindow = window
  // App shortcuts (Ctrl+K, Ctrl+1…9) are caught before the page sees them, in
  // the shell and in the provider view alike: a site's own Ctrl+K does not run
  // inside Glaia.
  const onShortcut = (event: Electron.Event, input: Electron.Input) => {
    if (isQuickSwitcherInput(input)) {
      event.preventDefault()
      toggleQuickSwitcher()
      return
    }
    const index = providerShortcutIndex(input)
    if (index === null) return
    event.preventDefault()
    window.webContents.send(IpcChannels.ProviderShortcut, index)
  }
  window.webContents.on('before-input-event', onShortcut)
  viewManager = new ViewManager(window, settingsManager, onShortcut)
  const fitMonitor = () => {
    if (window.isDestroyed() || window.isFullScreen() || window.isMaximized()) return
    const bounds = window.getBounds()
    const area = screen.getDisplayMatching(bounds).workArea
    const width = Math.min(bounds.width, area.width)
    const height = Math.min(bounds.height, area.height)
    window.setBounds({ width, height,
      x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)) })
  }
  screen.on('display-metrics-changed', fitMonitor)
  screen.on('display-removed', fitMonitor)
  window.on('closed', () => {
    screen.removeListener('display-metrics-changed', fitMonitor)
    screen.removeListener('display-removed', fitMonitor)
  })
  window.webContents.on('did-finish-load', () => {
    window.webContents.setZoomFactor(settingsManager.get().zoomFactor)
  })

  attachWebContentsLogging(window.webContents, 'shell')

  window.on('closed', () => {
    log.info('main window closed')
    if (mainWindow === window) {
      mainWindow = null
      viewManager = null
    }
  })

  window.webContents.setWindowOpenHandler((details) => {
    log.info('shell window-open denied', { url: details.url })
    if (details.url.startsWith('https://')) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    const allowedDev = process.env['ELECTRON_RENDERER_URL']
    if (allowedDev && url.startsWith(allowedDev)) return
    if (url.startsWith('file://')) return
    log.warn('shell navigation blocked', { url })
    event.preventDefault()
  })

  // `ready-to-show` waits for the first frame, which may never come (locked screen,
  // minimal graphical sessions): without it only the splash would stay. A loaded page is enough.
  let revealed = false
  const reveal = (): void => {
    if (revealed || window.isDestroyed()) return
    revealed = true
    log.info('shell shown')
    window.show()
    closeSplashWindow()
    if (isDev && process.env['ELECTRON_RENDERER_URL']) {
      window.webContents.openDevTools({ mode: 'detach' })
    }
    const settings = settingsManager.get()
    if (settings.selectedProviderId) {
      const provider = registry.get(settings.selectedProviderId)
      if (provider && viewManager) {
        log.info('restoring last selected provider', { id: provider.id })
        viewManager.openProvider(provider)
        void recordProviderOpen()
      }
    }
  }
  window.on('ready-to-show', reveal)
  window.webContents.on('did-finish-load', reveal)

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    log.info('loading dev renderer', { url: process.env['ELECTRON_RENDERER_URL'] })
    await window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    const file = join(__dirname, '../renderer/index.html')
    log.info('loading file renderer', { file })
    await window.loadFile(file)
  }
}

async function recordProviderOpen(): Promise<void> {
  try {
    await donationStore.update((state) => countProviderOpen(state, appealNow()))
  } catch (error) {
    log.warn('donation appeal counter not saved', { error: String(error) })
  }
}

const assistantServerOptions = () => ({
  source: join(__dirname, 'mcp', 'glaia-mcp.cjs'),
  userDataDir: app.getPath('userData'),
  dataDir: getGlaiaDocumentsDir(),
  execPath: process.execPath,
  appImage: ownAppImage(process),
})

/** An assistant asked to show a provider: only with the permission to act, and a provider that exists. */
async function showRequestedProvider(): Promise<void> {
  const providerId = await takeOpenRequest(getGlaiaDocumentsDir())
  await settingsManager.refreshAccess()
  if (!providerId || settingsManager.get().assistantAccess !== 'write' || !registry.get(providerId)) return
  log.info('provider shown for an assistant', { id: providerId })
  if (!mainWindow || mainWindow.isDestroyed()) {
    // macOS keeps the app open without windows: the new one opens on the selected provider.
    await updateSettings({ selectedProviderId: providerId })
    await createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  mainWindow.webContents.send(IpcChannels.ProviderShow, providerId)
}

async function followAssistants(): Promise<void> {
  // A request left while Glaia was closed is not for this session.
  await takeOpenRequest(getGlaiaDocumentsDir())
  const failed = (what: string) => (error: unknown) => log.warn(what, { error: String(error) })
  watchDataFolder({ catalog: getProviderCatalogPath(), settings: getSettingsPath() }, {
    catalog: () => {
      registry.refresh().then((changed) => {
        if (!changed) return
        viewManager?.follow(registry.list(), false)
        mainWindow?.webContents.send(IpcChannels.ProvidersChanged, registry.list())
      }, failed('catalog not read again'))
    },
    settings: () => {
      settingsManager.refreshAccess().then((changed) => {
        if (changed) mainWindow?.webContents.send(IpcChannels.SettingsChanged, settingsManager.get())
      }, failed('settings not read again'))
    },
    openRequest: () => void showRequestedProvider().catch(failed('provider not shown')),
    error: failed('data folder no longer followed'),
  })
  // After an update, assistants already connected get this version's server.
  if (settingsManager.get().assistantAccess !== 'off') await installAssistantServer(assistantServerOptions())
}

function registerIpcHandlers(): void {
  ipcMain.handle(IpcChannels.AssistantsLaunch, () => assistantLaunch(assistantServerOptions()))
  ipcMain.handle(IpcChannels.AppGetVersion, () => appVersion)
  ipcMain.handle(IpcChannels.AppUpdateReminder, async () => {
    // The donation appeal wins: the reminder is not recorded either, so it
    // shows on the next launch.
    const { show, record } = donationAppealShown
      ? { show: false, record: null }
      : decideUpdateReminder(new Date(__GLAIA_BUILD_DATE__), updateStore.get().lastShownAt, appealNow())
    if (record) {
      try {
        await updateStore.update((state) => ({ ...state, lastShownAt: record }))
      } catch (error) {
        log.warn('update reminder date not saved', { error: String(error) })
      }
    }
    if (show) log.info('showing update reminder', { builtAt: __GLAIA_BUILD_DATE__ })
    return {
      show,
      version: appVersion,
      builtAt: __GLAIA_BUILD_DATE__,
      channel: updateChannel(process.platform, { APPIMAGE: ownAppImage(process) }, app.isPackaged),
    }
  })
  ipcMain.handle(IpcChannels.AppOpenReleases, async () => {
    log.info('opening release page')
    await shell.openExternal(RELEASES_URL)
    return true
  })
  ipcMain.handle(IpcChannels.AppDonationAppeal, async () => {
    const { info, next } = answerAppeal(donationStore.get(), appealNow(), registry.list().length)
    if (next) {
      try {
        await donationStore.update(() => next)
      } catch (error) {
        log.warn('donation appeal month not saved', { error: String(error) })
      }
    }
    if (info.show) {
      donationAppealShown = true
      log.info('showing monthly donation appeal')
    }
    return info
  })
  ipcMain.handle(IpcChannels.AppDonate, async (_event, amount: unknown) => {
    const url = donationUrl(amount)
    if (!url) throw new Error('amount not allowed')
    log.info('opening donation page', { amount: amount ?? null })
    await shell.openExternal(url)
    return true
  })
  ipcMain.handle(IpcChannels.AppReportBug, async () => {
    const mailto = buildBugReportMailto()
    log.info('opening bug report mail')
    await shell.openExternal(mailto)
    return true
  })

  ipcMain.handle(IpcChannels.SettingsGet, () => settingsManager.get())
  ipcMain.handle(
    IpcChannels.SettingsUpdate,
    async (_event: IpcMainInvokeEvent, patch: unknown) => {
      const partial = AppSettingsSchema.partial().parse(patch ?? {})
      const updated = await updateSettings(partial as Partial<AppSettings>)
      if (
        viewManager &&
        mainWindow &&
        Object.prototype.hasOwnProperty.call(partial, 'compactSidebar')
      ) {
        viewManager.refreshLayout()
      }
      log.debug('settings updated', partial)
      return updated
    }
  )

  ipcMain.handle(IpcChannels.ProvidersList, () => registry.list())

  ipcMain.handle(
    IpcChannels.ProvidersCreate,
    async (_event, provider: unknown) => {
      const created = await registry.create(provider)
      log.info('provider created', { id: created.id })
      return created
    }
  )

  ipcMain.handle(
    IpcChannels.ProvidersUpdate,
    async (_event, provider: unknown) => {
      const updated = await registry.update(provider)
      viewManager?.follow([updated], true)
      log.info('provider updated', { id: updated.id })
      return updated
    }
  )

  ipcMain.handle(
    IpcChannels.ProvidersDelete,
    async (_event, providerId: unknown) => {
      if (typeof providerId !== 'string') {
        throw new Error('providerId must be a string')
      }
      const removed = await registry.delete(providerId)
      const settings = settingsManager.get()
      if (removed && settings.selectedProviderId === providerId) {
        await settingsManager.update({ selectedProviderId: null })
        viewManager?.closeCurrentProvider()
      }
      log.info('provider delete', { id: providerId, removed })
      return removed
    }
  )

  ipcMain.handle(IpcChannels.ProvidersReorder, async (_event, ids: unknown) => {
    const list = await registry.reorder(ids)
    log.info('providers reordered', { count: list.length })
    return list
  })

  ipcMain.handle(
    IpcChannels.ProvidersResetSession,
    async (_event, providerId: unknown) => {
      if (typeof providerId !== 'string') {
        throw new Error('providerId must be a string')
      }
      const provider = registry.get(providerId)
      if (!provider || !viewManager) return false
      log.info('reset session', { id: providerId })
      await viewManager.resetSession(provider)
      return true
    }
  )

  ipcMain.handle(IpcChannels.ProvidersExport, async () => {
    if (!mainWindow) return false
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      title: mainT('exportTitle'),
      defaultPath: 'glaia-providers.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePath) return false
    const catalog = registry.exportCatalog()
    await fs.writeFile(filePath, JSON.stringify(catalog, null, 2), 'utf8')
    log.info('catalog exported', { filePath })
    return true
  })

  ipcMain.handle(IpcChannels.ProvidersImport, async () => {
    if (!mainWindow) return null
    const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
      title: mainT('importTitle'),
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    })
    const first = filePaths[0]
    if (canceled || !first) return null
    try {
      const content = await fs.readFile(first, 'utf8')
      const parsed = JSON.parse(content)
      const result = await registry.importCatalog(parsed)
      viewManager?.follow(registry.list(), true)
      log.info('catalog imported', { filePath: first, ...result })
      return result
    } catch (e) {
      log.error('catalog import failed', { error: String(e) })
      throw new Error(mainT('invalidCatalog'))
    }
  })

  ipcMain.handle(
    IpcChannels.ProviderViewOpen,
    async (_event, providerId: unknown) => {
      if (typeof providerId !== 'string') {
        throw new Error('providerId must be a string')
      }
      const provider = registry.get(providerId)
      if (!provider || !viewManager) return false
      log.info('open provider view', { id: providerId })
      viewManager.openProvider(provider)
      viewManager.focusProvider()
      await settingsManager.update({ selectedProviderId: providerId })
      void recordProviderOpen()
      return true
    }
  )

  ipcMain.handle(IpcChannels.ProviderViewClose, async () => {
    log.info('close provider view')
    viewManager?.closeCurrentProvider()
    await settingsManager.update({ selectedProviderId: null })
    return true
  })

  ipcMain.handle(IpcChannels.ProviderViewReload, () => viewManager?.reload())
  ipcMain.handle(IpcChannels.ProviderViewHardReload, () =>
    viewManager?.hardReload()
  )
  ipcMain.handle(IpcChannels.ProviderViewBack, () => viewManager?.navigateBack())
  ipcMain.handle(IpcChannels.ProviderViewForward, () =>
    viewManager?.navigateForward()
  )
  ipcMain.handle(IpcChannels.ProviderViewGoHome, () => viewManager?.goHome())
  ipcMain.handle(IpcChannels.ProviderViewOpenExternal, () =>
    viewManager?.openExternal()
  )

  ipcMain.handle(
    IpcChannels.ProviderViewSetBounds,
    (_event, bounds: unknown) => {
      if (!viewManager || !bounds || typeof bounds !== 'object') return
      const b = bounds as Record<string, unknown>
      if (
        typeof b.x !== 'number' ||
        typeof b.y !== 'number' ||
        typeof b.width !== 'number' ||
        typeof b.height !== 'number'
      ) {
        return
      }
      viewManager.setHostBounds({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
      })
    }
  )

  ipcMain.handle(
    IpcChannels.ProviderViewSetVisible,
    (_event, visible: unknown) => {
      if (!viewManager) return
      viewManager.setVisible(Boolean(visible))
    }
  )

  // Renderer/preload log forwarding
  ipcMain.on(LOG_IPC_CHANNEL, (_event, raw: unknown) => {
    if (!raw || typeof raw !== 'object') return
    const r = raw as Partial<LogRecord>
    if (
      typeof r.level !== 'string' ||
      typeof r.scope !== 'string' ||
      typeof r.message !== 'string' ||
      typeof r.ts !== 'string'
    ) {
      return
    }
    rootLogger.ingest(r as LogRecord)
  })
}

function applyGlobalSecurity(): void {
  // Glaia's own window only writes to the clipboard: the Copy button of the settings.
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(permission === 'clipboard-sanitized-write')
    }
  )
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => permission === 'clipboard-sanitized-write')

  app.on(
    'certificate-error',
    (event, _webContents, url, error, _certificate, callback) => {
      log.error('certificate error', { url, error })
      event.preventDefault()
      callback(false)
    }
  )

  app.on('web-contents-created', (_event, contents) => {
    contents.on('zoom-changed', (_event, direction) => {
      void stepZoom(direction === 'in' ? 1 : -1).catch((error) => log.error('zoom failed', { error: String(error) }))
    })
    contents.on('will-attach-webview', (e) => {
      log.warn('will-attach-webview blocked')
      e.preventDefault()
    })
  })
}

process.on('uncaughtException', (err) => {
  log.error('uncaughtException', { error: String(err), stack: err.stack })
})
process.on('unhandledRejection', (reason) => {
  log.error('unhandledRejection', { reason: String(reason) })
})

app.whenReady().then(async () => {
  configureFileLogging(getLogPath())
  log.info('app ready', { electron: process.versions.electron })
  createSplashWindow()
  applyGlobalSecurity()
  await registry.load()
  log.info('registry loaded', { count: registry.list().length })
  await settingsManager.load()
  log.info('settings loaded', settingsManager.get())
  await donationStore.load()
  await updateStore.load()
  buildApplicationMenu()
  registerIpcHandlers()
  await followAssistants().catch((error) => log.warn('assistants not followed', { error: String(error) }))
  await createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  log.info('all windows closed')
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
