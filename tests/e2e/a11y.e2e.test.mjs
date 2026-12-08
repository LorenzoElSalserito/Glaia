/**
 * Keyboard and screen-reader checks for the shell dialogs (WCAG 2.2: 2.1.2,
 * 2.4.3, 2.4.7, 3.1.1, 4.1.2, 4.1.3).
 * Run: npm run build && xvfb-run -a npm run test:e2e:a11y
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
  dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-a11y-'))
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
  await page.locator('.sidebar').waitFor()
})

after(async () => {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
})

const focusInfo = () => page.evaluate(() => ({
  inDialog: Boolean(document.activeElement?.closest('[role="dialog"]')),
  text: document.activeElement?.textContent?.trim() ?? '',
}))

for (const [opener, title] of [['Apri impostazioni', 'Impostazioni'], ['Informazioni su Glaia', 'Informazioni su Glaia']]) {
  test(`${title}: dialog role on the panel, focus inside, Tab trapped, background inert, focus restored`, async () => {
    const button = page.getByRole('button', { name: opener, exact: true })
    await button.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: title, exact: true })
    await dialog.waitFor()
    assert.equal(await dialog.evaluate((el) => el.classList.contains('modal')), true, 'role sits on .modal')
    assert.equal((await focusInfo()).inDialog, true, 'focus moved into the dialog')
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab')
      assert.equal((await focusInfo()).inDialog, true, 'Tab stays in the dialog')
    }
    assert.equal(await page.locator('.sidebar').evaluate((el) => el.inert), true, 'sidebar inert behind the dialog')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await page.locator('.sidebar').evaluate((el) => el.inert), false)
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), opener, 'focus back on the opener')
  })
}

test('document language follows the interface language', async () => {
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'it')
  await page.evaluate(() => window.glaia.settings.update({ locale: 'en' }))
  await page.waitForFunction(() => document.documentElement.lang === 'en')
  await page.evaluate(() => window.glaia.settings.update({ locale: 'it' }))
})

test('status messages use a live region that is always present', async () => {
  const region = page.locator('[role="status"]')
  assert.equal(await region.count(), 1)
  assert.equal((await region.textContent()).trim(), '')
})

test('F6 switches focus between interface and provider (menu accelerator)', async () => {
  const items = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().items.find((item) => item.role === 'viewmenu').submenu.items.map((item) => item.accelerator))
  assert.ok(items.includes('F6'), 'View menu has an F6 item')
})
