/**
 * End-to-end checks for Ctrl+1…9 and the provider order (keyboard, drag,
 * details panel buttons; WCAG 2.2: 2.1.1, 2.5.7, 4.1.3). Provider pages are
 * served locally, no network.
 * Run: npm run build && xvfb-run -a npm run test:e2e:order
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const mainEntry = process.env.GLAIA_E2E_MAIN || path.join(root, 'out', 'main', 'index.js')
let app
let page
let dir

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-order-'))
  for (const sub of ['profile', 'tmp', 'config']) await mkdir(path.join(dir, sub))
  await writeFile(path.join(dir, 'config', 'user-dirs.dirs'), `XDG_DOCUMENTS_DIR="${dir}"\n`)
  app = await electron.launch({
    args: [path.join(root, 'tests/e2e/launch.cjs'), '--no-sandbox', '--disable-gpu'],
    cwd: root,
    env: { ...process.env, GLAIA_TEST_DIR: dir, GLAIA_TEST_MAIN: mainEntry, TMPDIR: path.join(dir, 'tmp'),
      XDG_CONFIG_HOME: path.join(dir, 'config'), XDG_CACHE_HOME: path.join(dir, 'cache') },
    timeout: 30_000,
  })
  for (let i = 0; i < 100 && !page; i++) {
    page = app.windows().find((w) => w.url().startsWith('file:'))
    if (!page) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(page, 'main renderer opened')
  await page.locator('.sidebar').waitFor()
  await app.evaluate(({ session }) => {
    for (const name of ['chatgpt', 'gemini', 'copilot', 'claude']) {
      session.fromPartition(`persist:provider.${name}.default`).protocol.handle('https', () =>
        new Response(`<!doctype html><html><body><h1>${name}</h1><input aria-label="Messaggio" autofocus></body></html>`,
          { headers: { 'content-type': 'text/html' } }))
    }
  })
})

after(async () => {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
})

async function poll(check, message) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(message)
}

/** Real key input through the main process, so before-input-event sees it. */
const pressCtrl = (digit, target = 'shell') =>
  app.evaluate(({ BrowserWindow }, [digit, target]) => {
    const window = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'))
    const wc = target === 'provider' ? window.contentView.children[0].webContents : window.webContents
    wc.sendInputEvent({ type: 'keyDown', keyCode: digit, modifiers: ['control'] })
    wc.sendInputEvent({ type: 'keyUp', keyCode: digit, modifiers: ['control'] })
  }, [digit, target])

const sidebarOrder = () =>
  page.locator('.sidebar .provider-row__select').evaluateAll((els) => els.map((el) => el.textContent.trim()))
const savedOrder = async () =>
  JSON.parse(await readFile(path.join(dir, 'Glaia', 'providers.catalog.json'), 'utf8')).providers.map((p) => p.name)
const activeProvider = () => page.locator('.sidebar [aria-current="page"]').textContent()
const button = (name) => page.locator('.sidebar').getByRole('button', { name, exact: true })

test('the first nine providers announce their Ctrl+N shortcut', async () => {
  assert.equal(await button('ChatGPT').getAttribute('aria-keyshortcuts'), 'Control+1')
  assert.equal(await button('Alibaba Qwen').getAttribute('aria-keyshortcuts'), 'Control+9')
  assert.equal(await button('Kimi').getAttribute('aria-keyshortcuts'), null)
  assert.equal(await button('Claude AI').getAttribute('title'), 'Claude AI (Ctrl+4)')
})

test('Ctrl+1…9 opens the provider at that position, also from inside a provider page', async () => {
  await pressCtrl('4')
  await poll(async () => (await activeProvider()) === 'Claude AI', 'Ctrl+4 opened Claude AI')
  await poll(() => app.evaluate(({ BrowserWindow }) =>
    Boolean(BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).contentView.children[0]?.webContents.isFocused())),
  'provider page has the focus')
  await pressCtrl('1', 'provider')
  await poll(async () => (await activeProvider()) === 'ChatGPT', 'Ctrl+1 from the provider page opened ChatGPT')
})

test('Ctrl+N does nothing while a dialog is open', async () => {
  await page.getByRole('button', { name: 'Apri impostazioni', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Impostazioni', exact: true })
  await settings.waitFor()
  await pressCtrl('2')
  await page.waitForTimeout(300)
  assert.equal(await activeProvider(), 'ChatGPT')
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'detached' })
})

test('Alt+arrows move the focused provider, keep the focus, announce and save', async () => {
  await button('Gemini').focus()
  await page.keyboard.press('Alt+ArrowDown')
  await poll(async () => (await sidebarOrder()).slice(0, 4).join() === 'ChatGPT,Microsoft Copilot,Gemini,Claude AI', 'Gemini moved down')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'Gemini', 'focus stays on Gemini')
  await page.getByRole('status').getByText('Gemini spostato in posizione 3 di 18.').waitFor()
  await poll(async () => (await savedOrder())[2] === 'Gemini', 'order saved in the catalog file')
  assert.equal(await button('Gemini').getAttribute('aria-keyshortcuts'), 'Control+3', 'shortcuts follow the order')

  await pressCtrl('3')
  await poll(async () => (await activeProvider()) === 'Gemini', 'Ctrl+3 now opens Gemini')

  await button('ChatGPT').focus()
  await page.keyboard.press('Alt+ArrowUp')
  await page.waitForTimeout(200)
  assert.equal((await sidebarOrder())[0], 'ChatGPT', 'the first provider cannot go higher')
})

test('drag and drop reorders the sidebar', async () => {
  await page.locator('.provider-row', { hasText: 'Kimi' }).dragTo(page.locator('.provider-row', { hasText: 'ChatGPT' }), {
    targetPosition: { x: 20, y: 4 },
  })
  await poll(async () => (await sidebarOrder())[0] === 'Kimi', 'Kimi dropped above ChatGPT')
  await poll(async () => (await savedOrder())[0] === 'Kimi', 'drag saved')
  assert.equal(await page.locator('.provider-row[data-drop], .provider-row[data-dragging]').count(), 0, 'drag styles cleared')
})

test('details panel: position and single-click move buttons', async () => {
  await page.getByRole('button', { name: 'Dettagli del provider Kimi', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Kimi', exact: true })
  await dialog.waitFor()
  await dialog.getByText('1 di 18').waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Sposta su', exact: true }).isDisabled(), true)
  await dialog.getByRole('button', { name: 'Sposta giù', exact: true }).click()
  await dialog.getByText('2 di 18').waitFor()
  await poll(async () => (await savedOrder())[1] === 'Kimi', 'button move saved')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
})

test('the order survives a restart', async () => {
  const before = await sidebarOrder()
  await app.close()
  app = await electron.launch({
    args: [path.join(root, 'tests/e2e/launch.cjs'), '--no-sandbox', '--disable-gpu'],
    cwd: root,
    env: { ...process.env, GLAIA_TEST_DIR: dir, GLAIA_TEST_MAIN: mainEntry, TMPDIR: path.join(dir, 'tmp'),
      XDG_CONFIG_HOME: path.join(dir, 'config'), XDG_CACHE_HOME: path.join(dir, 'cache') },
    timeout: 30_000,
  })
  page = null
  for (let i = 0; i < 100 && !page; i++) {
    page = app.windows().find((w) => w.url().startsWith('file:'))
    if (!page) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await page.locator('.sidebar').waitFor()
  await poll(async () => (await sidebarOrder()).join() === before.join(), 'same order after restart')
})
