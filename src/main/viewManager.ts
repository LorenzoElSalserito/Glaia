import {
  BrowserWindow,
  Menu,
  WebContentsView,
  session,
  shell,
  type MenuItemConstructorOptions,
  type Session,
} from 'electron'
import type {
  ProviderManifest,
  ProviderViewBounds,
  ProviderViewState,
} from '../shared/contracts'
import { IpcChannels } from '../shared/contracts'
import type { SettingsManager } from './settings'

const HIDDEN_BOUNDS = { x: 0, y: 0, width: 0, height: 0 }
/** Chromium's code for a load that was stopped. */
const ERR_ABORTED = -3

type ContextMenuLabels = {
  cut: string
  copy: string
  paste: string
  selectAll: string
}

const CONTEXT_MENU_LABELS: Record<'it' | 'en', ContextMenuLabels> = {
  it: {
    cut: 'Taglia',
    copy: 'Copia',
    paste: 'Incolla',
    selectAll: 'Seleziona tutto',
  },
  en: {
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    selectAll: 'Select All',
  },
}

export class ViewManager {
  private currentView: WebContentsView | null = null
  private currentProvider: ProviderManifest | null = null
  private hostBounds: ProviderViewBounds | null = null
  private visible = true
  /** Why the page on screen did not load, until the next load. */
  private failure: { code: string; message: string } | null = null
  private readonly mainWindow: BrowserWindow
  private readonly settingsManager: SettingsManager
  /** App shortcuts that must work with the focus inside the provider page. */
  private readonly onBeforeInput: (event: Electron.Event, input: Electron.Input) => void

  constructor(
    mainWindow: BrowserWindow,
    settingsManager: SettingsManager,
    onBeforeInput: (event: Electron.Event, input: Electron.Input) => void
  ) {
    this.mainWindow = mainWindow
    this.settingsManager = settingsManager
    this.onBeforeInput = onBeforeInput
    this.mainWindow.on('resize', () => this.applyBounds())
    this.mainWindow.on('closed', () => {
      this.currentView = null
      this.currentProvider = null
      this.hostBounds = null
    })
  }

  public openProvider(provider: ProviderManifest): void {
    if (
      this.currentProvider &&
      this.currentProvider.id === provider.id &&
      this.currentView
    ) {
      this.broadcastState()
      return
    }

    this.detachCurrentView()

    this.currentProvider = provider
    this.failure = null

    const partitionSession = session.fromPartition(provider.partition)
    this.applySessionPolicies(partitionSession, provider)

    const view = new WebContentsView({
      webPreferences: {
        session: partitionSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: true,
      },
    })

    this.attachWebContentsListeners(view)

    if (provider.userAgentMode === 'custom' && provider.customUserAgent) {
      view.webContents.setUserAgent(provider.customUserAgent)
    }

    view.webContents.setZoomFactor(this.settingsManager.get().zoomFactor)
    this.currentView = view
    this.mainWindow.contentView.addChildView(view)
    this.applyBounds()

    void view.webContents.loadURL(provider.startUrl)
  }

  /**
   * The catalog changed: the provider on screen takes its new details. Its page
   * opens again when the person gave it another address, when it had not loaded,
   * or when its session changed; otherwise it stays, with what is written in it.
   */
  public follow(providers: ProviderManifest[], byPerson: boolean): void {
    const before = this.currentProvider
    const provider = providers.find((item) => item.id === before?.id)
    if (!before || !provider || !this.currentView) return
    const newAddress = provider.startUrl !== before.startUrl && (byPerson || this.failure)
    // A page keeps the session it was opened in, with the permissions of that session.
    if (newAddress || provider.partition !== before.partition) {
      this.detachCurrentView()
      this.openProvider(provider)
      return
    }
    this.currentProvider = provider
    this.applySessionPolicies(session.fromPartition(provider.partition), provider)
  }

  /** Keyboard focus goes to the provider page (WCAG 2.1.1). */
  public focusProvider(): void {
    if (this.currentView && this.visible) this.currentView.webContents.focus()
  }

  /**
   * F6: moves keyboard focus between Glaia's interface and the provider page,
   * so keyboard users can always leave the native view (WCAG 2.1.2).
   */
  public toggleFocus(): void {
    const wc = this.currentView?.webContents
    if (wc && this.visible && !wc.isFocused()) wc.focus()
    else this.mainWindow.webContents.focus()
  }

  public setHostBounds(bounds: ProviderViewBounds): void {
    if (!Object.values(bounds).every(Number.isFinite)) return
    this.hostBounds = bounds
    this.applyBounds()
  }

  public setVisible(visible: boolean): void {
    if (this.visible === visible) return
    this.visible = visible
    // A hidden view must not keep keyboard focus: dialogs open in the shell.
    if (!visible && this.currentView?.webContents.isFocused()) this.mainWindow.webContents.focus()
    this.applyBounds()
  }

  public closeCurrentProvider(): void {
    this.detachCurrentView()
    this.currentProvider = null
    this.broadcastState()
  }

  public reload(): void {
    if (!this.currentView) return
    this.currentView.webContents.reload()
  }

  public hardReload(): void {
    if (!this.currentView) return
    this.currentView.webContents.reloadIgnoringCache()
  }

  public navigateBack(): void {
    if (!this.currentView) return
    const wc = this.currentView.webContents
    if (wc.canGoBack()) wc.goBack()
  }

  public navigateForward(): void {
    if (!this.currentView) return
    const wc = this.currentView.webContents
    if (wc.canGoForward()) wc.goForward()
  }

  public goHome(): void {
    if (!this.currentView || !this.currentProvider) return
    const target = this.currentProvider.homeUrl ?? this.currentProvider.startUrl
    void this.currentView.webContents.loadURL(target)
  }

  public openExternal(): void {
    if (!this.currentView) return
    // A first page that did not load leaves no address behind.
    const url = this.currentView.webContents.getURL() || this.currentProvider?.startUrl
    if (url && url.startsWith('https://')) {
      void shell.openExternal(url)
    }
  }

  public async resetSession(provider: ProviderManifest): Promise<void> {
    const isActive =
      this.currentProvider !== null && this.currentProvider.id === provider.id
    if (isActive) {
      this.detachCurrentView()
    }

    const partitionSession = session.fromPartition(provider.partition)
    await partitionSession.clearStorageData({
      storages: [
        'cookies',
        'filesystem',
        'indexdb',
        'localstorage',
        'shadercache',
        'serviceworkers',
        'cachestorage',
      ],
    })
    await partitionSession.clearCache()
    await partitionSession.clearAuthCache()

    if (isActive) {
      this.openProvider(provider)
    }
  }

  public getCurrentState(): ProviderViewState | null {
    if (!this.currentView || !this.currentProvider) return null
    return this.computeState()
  }

  private detachCurrentView(): void {
    if (!this.currentView) return
    try {
      this.mainWindow.contentView.removeChildView(this.currentView)
    } catch {
      // already removed
    }
    try {
      this.currentView.webContents.removeAllListeners()
      if (!this.currentView.webContents.isDestroyed()) {
        this.currentView.webContents.close()
      }
    } catch {
      // best effort
    }
    this.currentView = null
  }

  private attachWebContentsListeners(view: WebContentsView): void {
    const wc = view.webContents

    wc.on('before-input-event', this.onBeforeInput)

    wc.setWindowOpenHandler((details) => {
      const url = details.url
      const provider = this.currentProvider
      if (!provider) return { action: 'deny' }
      const isExternalAllowed = this.matchesExternal(url, provider)
      if (isExternalAllowed || !provider.allowPopups) {
        if (url.startsWith('https://')) {
          void shell.openExternal(url)
        }
        return { action: 'deny' }
      }
      return { action: 'deny' }
    })

    wc.on('will-navigate', (event, url) => {
      try {
        const parsed = new URL(url)
        const provider = this.currentProvider
        if (!provider) return event.preventDefault()
        if (this.matchesExternal(url, provider)) {
          event.preventDefault()
          if (url.startsWith('https://')) void shell.openExternal(url)
          return
        }
        if (provider.allowedHosts && provider.allowedHosts.length > 0) {
          const allowed = provider.allowedHosts.some(
            (host) =>
              parsed.hostname === host || parsed.hostname.endsWith('.' + host)
          )
          if (!allowed) {
            event.preventDefault()
          }
        }
      } catch {
        event.preventDefault()
      }
    })

    wc.on('context-menu', (_event, params) => {
      const labels =
        CONTEXT_MENU_LABELS[this.settingsManager.get().locale] ??
        CONTEXT_MENU_LABELS.it
      const { editFlags, isEditable } = params
      const template: MenuItemConstructorOptions[] = []

      if (editFlags.canCut && isEditable) {
        template.push({ label: labels.cut, role: 'cut' })
      }
      if (editFlags.canCopy) {
        template.push({ label: labels.copy, role: 'copy' })
      }
      if (editFlags.canPaste && isEditable) {
        template.push({ label: labels.paste, role: 'paste' })
      }
      if (editFlags.canSelectAll) {
        template.push({ label: labels.selectAll, role: 'selectAll' })
      }

      if (template.length === 0) return
      Menu.buildFromTemplate(template).popup({ window: this.mainWindow })
    })

    wc.on('did-finish-load', () => wc.setZoomFactor(this.settingsManager.get().zoomFactor))
    wc.on('did-start-loading', () => this.broadcastState())
    wc.on('did-stop-loading', () => this.broadcastState())
    wc.on('did-navigate', () => this.broadcastState())
    wc.on('did-navigate-in-page', () => this.broadcastState())
    wc.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
      if (!isMainFrame) return
      // A load stopped by the person or by the next one is not a failure.
      if (errorCode === ERR_ABORTED) return
      this.failure = { code: String(errorCode), message: errorDescription }
      this.broadcastState()
    })
    wc.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) this.failure = null
    })
  }

  private applySessionPolicies(s: Session, provider: ProviderManifest): void {
    s.setPermissionRequestHandler((_webContents, permission, callback) => {
      const granted = this.evaluatePermission(permission, provider)
      callback(granted)
    })
    s.setPermissionCheckHandler((_webContents, permission) => {
      return this.evaluatePermission(permission, provider)
    })
  }

  private evaluatePermission(permission: string, provider: ProviderManifest): boolean {
    switch (permission) {
      case 'clipboard-read':
        return provider.allowClipboardRead
      case 'clipboard-write':
      case 'clipboard-sanitized-write':
        return provider.allowClipboardWrite
      case 'notifications':
        return provider.allowNotifications
      default:
        return false
    }
  }

  private matchesExternal(url: string, provider: ProviderManifest): boolean {
    if (!provider.externalUrlPatterns || provider.externalUrlPatterns.length === 0) {
      return false
    }
    return provider.externalUrlPatterns.some((pattern) =>
      url.startsWith(pattern.replace('*', ''))
    )
  }

  private applyBounds(): void {
    if (!this.currentView) return
    if (!this.visible) {
      this.currentView.setBounds(HIDDEN_BOUNDS)
      return
    }
    if (!this.hostBounds) {
      this.currentView.setBounds(HIDDEN_BOUNDS)
      return
    }
    // DOM reports CSS pixels; native views use device-independent pixels.
    const factor = this.mainWindow.webContents.getZoomFactor()
    const content = this.mainWindow.getContentBounds()
    const b = this.hostBounds
    const x = Math.min(content.width, Math.max(0, Math.round(b.x * factor)))
    const y = Math.min(content.height, Math.max(0, Math.round(b.y * factor)))
    this.currentView.setBounds({ x, y,
      width: Math.max(0, Math.min(content.width - x, Math.round((b.x + b.width) * factor) - x)),
      height: Math.max(0, Math.min(content.height - y, Math.round((b.y + b.height) * factor) - y)),
    })
  }

  public refreshZoom(): void {
    this.currentView?.webContents.setZoomFactor(this.settingsManager.get().zoomFactor)
    this.applyBounds()
  }

  private computeState(): ProviderViewState {
    const wc = this.currentView!.webContents
    const provider = this.currentProvider!
    return {
      providerId: provider.id,
      canGoBack: wc.canGoBack(),
      canGoForward: wc.canGoForward(),
      isLoading: wc.isLoading(),
      currentUrl: wc.getURL() || null,
      lastErrorCode: this.failure?.code ?? null,
      lastErrorMessage: this.failure?.message ?? null,
    }
  }

  private broadcastState(): void {
    if (!this.currentView || !this.currentProvider) {
      this.mainWindow.webContents.send(IpcChannels.ProviderViewState, null)
      return
    }
    this.mainWindow.webContents.send(IpcChannels.ProviderViewState, this.computeState())
  }

  public refreshLayout(): void {
    this.applyBounds()
  }
}
