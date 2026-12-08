import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, rename } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { _electron as electron } from 'playwright-core'

const manifest = JSON.parse(await readFile(process.env.GLAIA_MIGRATION_MANIFEST || 'build/certification/migration.json', 'utf8'))
const partition = 'persist:provider.migration.default'
const url = 'https://migration.test/'
let application
async function launch(executable, directory) {
  application = await electron.launch({ executablePath: executable, args: ['--no-sandbox', '--disable-gpu', '--password-store=basic'],
    env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1', TMPDIR: path.join(directory, 'tmp'), XDG_CONFIG_HOME: path.join(directory, 'config'), XDG_CACHE_HOME: path.join(directory, 'cache') }, timeout: 30000 })
  for (let i = 0; i < 100; i++) {
    const page = application.windows().find((p) => p.url().startsWith('file:'))
    if (page) {
      await page.locator('.sidebar').waitFor()
      assert.equal(await application.evaluate(({ app }) => app.getPath('documents')), directory)
      await application.evaluate(({ session }, partition) => {
        session.fromPartition(partition).protocol.handle('https', () => new Response('<!doctype html><html><body><h1>Migration fixture</h1><input></body></html>', { headers: { 'content-type': 'text/html' } }))
      }, partition)
      return page
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.fail('main window did not load')
}
async function providerScript(script) {
  return application.evaluate(async ({ BrowserWindow }, script) => {
    const w = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'))
    const wc = w.contentView.children[0].webContents
    if (wc.isLoading()) await new Promise((resolve) => wc.once('did-stop-loading', resolve))
    return wc.executeJavaScript(script)
  }, script)
}
async function close() {
  if (!application) return
  await application.evaluate(async ({ session }, partition) => {
    const s = session.fromPartition(partition)
    s.flushStorageData()
    await s.cookies.flushStore()
  }, partition)
  await application.close()
  application = null
}
async function checkData(page, expectedSettings, expectedProvider) {
  const settings = await page.evaluate(() => window.glaia.settings.get())
  for (const [key, value] of Object.entries(expectedSettings)) assert.deepEqual(settings[key], value, `setting ${key} retained`)
  const provider = await page.evaluate(async () => (await window.glaia.providers.list()).find((p) => p.id === 'migration'))
  assert.deepEqual(provider, expectedProvider, 'provider manifest and partition retained')
  await page.evaluate(() => window.glaia.providerView.open('migration'))
  await page.evaluate(() => window.glaia.providerView.goHome())
  const stored = await providerScript(`(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('migration-db', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    const value = await new Promise((resolve, reject) => { const r = db.transaction('messages').objectStore('messages').get('draft'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    db.close()
    return { local: localStorage.getItem('draft'), indexed: value }
  })()`)
  assert.deepEqual(stored, { local: 'draft from old release', indexed: 'IndexedDB from old release' })
  const cookies = await application.evaluate(async ({ session }, partition) => session.fromPartition(partition).cookies.get({ name: 'migration-session' }), partition)
  assert.equal(cookies[0]?.value, 'session-preserved')
}

for (const baseline of manifest.baselines) {
  test(`migration ${baseline.version} -> ${manifest.version}: DEB -> RPM -> AppImage, settings/catalog/cookies/localStorage/IndexedDB`, { timeout: 120000 }, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'glaia-migration-'))
    try {
      await mkdir(path.join(directory, 'config'))
      await mkdir(path.join(directory, 'tmp'))
      await writeFile(path.join(directory, 'config/user-dirs.dirs'), `XDG_DOCUMENTS_DIR="${directory}"\n`)
      const old = await launch(baseline.executable, directory)
      assert.equal(await old.evaluate(() => window.glaia.app.getVersion()), baseline.version)
      const expectedSettings = { theme: 'dark', locale: 'en', compactSidebar: true, reducedMotion: true, showProviderLabels: false, confirmBeforeReset: false }
      if (baseline.version !== '0.1.3') expectedSettings.zoomFactor = 1.25
      await old.evaluate((patch) => window.glaia.settings.update(patch), expectedSettings)
      const provider = await old.evaluate((partition) => window.glaia.providers.create({ schemaVersion: '1.0', id: 'migration', name: 'Migration preserved', startUrl: 'https://migration.test/', partition, allowClipboardWrite: true, description: 'Personal provider retained' }), partition)
      await old.evaluate(() => window.glaia.providerView.open('migration'))
      await application.evaluate(async ({ session }, partition) => session.fromPartition(partition).cookies.set({ url: 'https://migration.test/', name: 'migration-session', value: 'session-preserved', expirationDate: Math.floor(Date.now() / 1000) + 86400, secure: true }), partition)
      await providerScript(`(async () => {
        localStorage.setItem('draft', 'draft from old release')
        const db = await new Promise((resolve, reject) => { const r = indexedDB.open('migration-db', 1); r.onupgradeneeded = () => r.result.createObjectStore('messages'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
        await new Promise((resolve, reject) => { const t = db.transaction('messages', 'readwrite'); t.objectStore('messages').put('IndexedDB from old release', 'draft'); t.oncomplete = resolve; t.onerror = () => reject(t.error) })
        db.close()
      })()`)
      const userData = await application.evaluate(({ app }) => app.getPath('userData'))
      await close()
      expectedSettings.selectedProviderId = 'migration'
      expectedSettings.zoomFactor ??= 1
      for (const target of manifest.targets) {
        const page = await launch(target.executable, directory)
        assert.equal(await page.evaluate(() => window.glaia.app.getVersion()), manifest.version)
        assert.equal(await application.evaluate(({ app }) => app.getPath('userData')), userData, 'all package formats share the existing profile')
        await checkData(page, expectedSettings, provider)
        await page.evaluate(() => window.glaia.settings.update({ zoomFactor: 1.5 }))
        expectedSettings.zoomFactor = 1.5
        await close()
      }
      // Also exercise legacy settings/catalog recovery from userData.
      const settingsFile = path.join(directory, 'Glaia/settings.json')
      const raw = JSON.parse(await readFile(settingsFile, 'utf8'))
      raw.lastSelectedProviderId = raw.selectedProviderId
      delete raw.selectedProviderId
      await writeFile(path.join(userData, 'settings.json'), JSON.stringify(raw))
      await rm(settingsFile)
      await rename(path.join(directory, 'Glaia/providers.catalog.json'), path.join(userData, 'providers.catalog.json'))
      const reopened = await launch(manifest.targets.at(-1).executable, directory)
      await checkData(reopened, expectedSettings, provider)
      assert.ok(JSON.parse(await readFile(settingsFile)).selectedProviderId === 'migration')
      await close()
    } finally {
      if (application) await application.close().catch(() => {})
      application = null
      await rm(directory, { recursive: true, force: true })
    }
  })
}
