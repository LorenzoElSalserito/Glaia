/**
 * End-to-end checks for user feedback and keyboard reach (WCAG 2.2: 2.1.1,
 * 2.2.1, 2.4.11, 3.3.1, 4.1.3): per-field form errors, the status message
 * visible next to an open provider, arrow keys in the toolbar.
 * Provider pages are served locally, no network.
 * Run: npm run build && xvfb-run -a npm run test:e2e:feedback
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const mainEntry = process.env.GLAIA_E2E_MAIN || path.join(root, 'out', 'main', 'index.js')
let app
let page
let dir

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-feedback-'))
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
    for (const name of ['chatgpt', 'gemini']) {
      session.fromPartition(`persist:provider.${name}.default`).protocol.handle('https', () =>
        new Response(`<!doctype html><html><body><h1>${name}</h1></body></html>`, { headers: { 'content-type': 'text/html' } }))
    }
  })
})

after(async () => {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
})

const focused = () => page.evaluate(() => ({ id: document.activeElement?.id, label: document.activeElement?.getAttribute('aria-label') }))

test('provider form: errors sit on their fields, the first invalid field takes the focus', async () => {
  await page.locator('.sidebar').getByRole('button', { name: '+ Aggiungi provider', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Aggiungi provider' })
  await dialog.waitFor()
  await dialog.getByLabel('URL iniziale').fill('http://example.com')
  await dialog.getByRole('button', { name: 'Salva provider', exact: true }).click()

  assert.equal((await focused()).id, 'provider-name', 'focus on the first invalid field')
  const name = dialog.locator('#provider-name')
  assert.equal(await name.getAttribute('aria-invalid'), 'true')
  assert.match(await name.getAttribute('aria-describedby'), /provider-name-error/)
  await dialog.getByText('Inserisci un nome per il provider', { exact: true }).waitFor()
  assert.equal(await dialog.locator('#provider-url').getAttribute('aria-invalid'), 'true')
  await dialog.getByText('L’URL iniziale deve usare https').waitFor()
  assert.equal(await dialog.locator('#provider-id').getAttribute('aria-invalid'), null, 'no id error while the name is empty: the id comes from it')

  await name.fill('ChatGPT')
  assert.equal(await name.getAttribute('aria-invalid'), null, 'editing a field clears its error')
  await dialog.getByLabel('URL iniziale').fill('https://')
  await dialog.getByRole('button', { name: 'Salva provider', exact: true }).click()
  assert.equal((await focused()).id, 'provider-id', 'a duplicate id is reported on the id field')
  await dialog.getByText('Esiste già un provider con questo identificativo: scegline un altro', { exact: true }).waitFor()
  await dialog.getByText('Inserisci un indirizzo completo, per esempio https://chat.example.com/').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
})

test('status message: visible in the sidebar while a provider is open, held on hover, closable', async () => {
  await page.locator('.sidebar').getByRole('button', { name: 'ChatGPT', exact: true }).click()
  await page.locator('.toolbar').waitFor()
  await page.locator('.sidebar').getByRole('button', { name: 'Gemini', exact: true }).focus()
  await page.keyboard.press('Alt+ArrowUp')
  const notice = page.locator('.sidebar__notice')
  await notice.getByText('Gemini spostato in posizione 1 di 18.').waitFor()
  assert.equal(await page.locator('[role="status"]').filter({ hasText: 'Gemini spostato' }).count(), 1, 'announced once by the live region')

  const visible = await notice.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const host = document.querySelector('.webview-host').getBoundingClientRect()
    return r.right <= host.left + 1 && r.bottom <= innerHeight + 1 && r.height > 0
  })
  assert.equal(visible, true, 'the message is outside the area the provider view covers')

  await notice.hover()
  await page.waitForTimeout(6500)
  assert.equal(await notice.count(), 1, 'kept while the pointer is on it')
  await notice.getByRole('button', { name: 'Chiudi il messaggio', exact: true }).click()
  assert.equal(await notice.count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), '+ Aggiungi provider', 'focus lands on a nearby control')
})

test('toolbar: one Tab stop, arrows, Home and End move between enabled buttons', async () => {
  const toolbar = page.getByRole('toolbar', { name: 'Comandi di navigazione provider' })
  const stops = await toolbar.locator('button').evaluateAll((els) => els.filter((el) => el.tabIndex === 0).length)
  assert.equal(stops, 1, 'a single Tab stop')
  await toolbar.locator('button[tabindex="0"]').focus()
  const first = (await focused()).label
  assert.equal(first, 'Ricarica', 'first enabled button (back and forward are disabled)')
  await page.keyboard.press('ArrowRight')
  const second = (await focused()).label
  assert.notEqual(second, first)
  assert.equal(await toolbar.locator('button[tabindex="0"]').getAttribute('aria-label'), second, 'the Tab stop moves with the arrows')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="toolbar"]'))), false, 'Shift+Tab leaves the toolbar in one step')
  await page.keyboard.press('Tab')
  assert.equal((await focused()).label, second, 'Tab comes back to the last used button')
  await page.keyboard.press('End')
  const last = (await focused()).label
  await page.keyboard.press('ArrowRight')
  assert.equal((await focused()).label, first, 'ArrowRight wraps to the first')
  await page.keyboard.press('ArrowLeft')
  assert.equal((await focused()).label, last, 'ArrowLeft wraps to the last')
  await page.keyboard.press('Home')
  assert.equal((await focused()).label, first)
  assert.equal(await toolbar.locator('button[tabindex="0"]').getAttribute('aria-label'), first, 'the Tab stop follows the focus')
})
