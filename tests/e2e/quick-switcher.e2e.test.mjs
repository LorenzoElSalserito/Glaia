/**
 * End-to-end checks for the Ctrl+K quick switcher (WCAG 2.2: 2.1.1, 2.1.2,
 * 2.4.3, 4.1.2, 4.1.3). Provider pages are served locally, no network.
 * Run: npm run build && xvfb-run -a npm run test:e2e:switcher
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
  dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-switcher-'))
  for (const sub of ['profile', 'tmp', 'config', 'Glaia']) await mkdir(path.join(dir, sub))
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
  // Serve every provider page locally.
  await app.evaluate(({ session }) => {
    for (const name of ['claude', 'perplexity', 'chatgpt']) {
      session.fromPartition(`persist:provider.${name}.default`).protocol.handle('https', (request) =>
        new Response(`<!doctype html><html><body><h1>${name}</h1><input aria-label="Messaggio" autofocus><p>${request.url}</p></body></html>`,
          { headers: { 'content-type': 'text/html' } }))
    }
  })
})

after(async () => {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
})

const switcher = () => page.getByRole('dialog', { name: 'Passa a un provider', exact: true })
const combobox = () => page.getByRole('combobox', { name: 'Cerca un provider', exact: true })
const activeProvider = () =>
  page.locator('.sidebar [aria-current="page"]').evaluateAll((els) => els.map((el) => el.textContent.trim()))

async function poll(check, message) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(message)
}

/**
 * Real key input through the main process (sendInputEvent), so the
 * before-input-event handler sees it. Playwright's CDP keys skip that hook.
 */
const pressCtrlK = (target = 'shell') =>
  app.evaluate(({ BrowserWindow }, target) => {
    const window = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'))
    const wc = target === 'provider' ? window.contentView.children[0].webContents : window.webContents
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] })
  }, target)

const activeOption = () =>
  page.evaluate(() => {
    const input = document.querySelector('[role="combobox"]')
    const id = input?.getAttribute('aria-activedescendant')
    return id ? document.getElementById(id)?.querySelector('.switcher__name')?.textContent.trim() : null
  })

test('Ctrl+K opens the switcher with focus in the search field; Ctrl+K again closes it', async () => {
  await page.locator('.sidebar').getByRole('button', { name: 'ChatGPT', exact: true }).focus()
  await pressCtrlK()
  await switcher().waitFor()
  assert.equal(await combobox().evaluate((el) => el === document.activeElement), true)
  assert.equal(await page.getByRole('option').count(), 18, 'whole catalog listed')
  assert.equal(await page.locator('.sidebar').evaluate((el) => el.inert), true, 'sidebar inert')
  await pressCtrlK()
  await switcher().waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'ChatGPT', 'focus restored')
})

test('type, arrows and Enter open a provider', async () => {
  await pressCtrlK()
  await switcher().waitFor()
  await page.keyboard.type('ai')
  const first = await activeOption()
  assert.equal(first, 'Claude AI', 'name word prefix ranks first in catalog order')
  await page.keyboard.press('ArrowDown')
  assert.notEqual(await activeOption(), first)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  assert.equal(await activeOption(), await page.locator('.switcher__name').last().textContent(), 'ArrowUp wraps to the end')
  await combobox().fill('perpl')
  assert.equal(await page.getByRole('option').count(), 1)
  assert.match(await page.locator('.switcher [role="status"]').textContent(), /^1 provider$/)
  await page.keyboard.press('Enter')
  await switcher().waitFor({ state: 'detached' })
  await poll(async () => (await activeProvider())[0] === 'Perplexity AI', 'Perplexity opened')
})

test('Ctrl+K works with the focus inside the provider page', async () => {
  await poll(() => app.evaluate(({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).contentView.children[0]
    return Boolean(view?.webContents.isFocused())
  }), 'provider view has the focus after opening')
  await pressCtrlK('provider')
  await switcher().waitFor()
  assert.equal(await combobox().evaluate((el) => el === document.activeElement), true, 'focus moved to the search field')
  assert.equal(await page.getByRole('option', { name: /Perplexity AI/ }).getByText('Aperto').count(), 1, 'open provider marked')
  await combobox().fill('claude')
  await page.getByRole('option', { name: /Claude AI/ }).click()
  await switcher().waitFor({ state: 'detached' })
  await poll(async () => (await activeProvider())[0] === 'Claude AI', 'Claude opened by mouse')
})

test('no match: message instead of the list, Enter does nothing, Escape closes', async () => {
  await pressCtrlK()
  await switcher().waitFor()
  await page.keyboard.type('zzz')
  await page.getByText('Nessun provider corrisponde a «zzz».').waitFor()
  assert.equal(await combobox().getAttribute('aria-activedescendant'), null)
  await page.keyboard.press('Enter')
  assert.equal(await switcher().count(), 1)
  await page.keyboard.press('Escape')
  await switcher().waitFor({ state: 'detached' })
  assert.deepEqual(await activeProvider(), ['Claude AI'])
})

test('Ctrl+K does not cover another dialog', async () => {
  await page.getByRole('button', { name: 'Apri impostazioni', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Impostazioni', exact: true })
  await settings.waitFor()
  await pressCtrlK()
  await page.waitForTimeout(300)
  assert.equal(await switcher().count(), 0)
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'detached' })
})

test('switcher fits 800x600 at 200% in both themes', async () => {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).setContentSize(800, 600)
  })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => window.glaia.settings.update({ theme, zoomFactor: 2 }), theme)
    await page.waitForTimeout(200)
    await pressCtrlK()
    await switcher().waitFor()
    await page.waitForTimeout(250)
    const layout = await page.locator('.switcher').evaluate((el) => {
      const r = el.getBoundingClientRect()
      const list = el.querySelector('.switcher__list')
      return { inside: r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
        horizontal: el.scrollWidth > el.clientWidth + 1, listScrolls: list.scrollHeight > list.clientHeight }
    })
    assert.deepEqual(layout, { inside: true, horizontal: false, listScrolls: true }, theme)
    // Park the pointer over the list: scrolling under it must not steal the highlight.
    const box = await page.locator('.switcher__list').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.press('Control+Home')
    assert.equal(await activeOption(), 'ChatGPT', 'Ctrl+Home goes to the first provider')
    for (let i = 0; i < 17; i++) await page.keyboard.press('ArrowDown')
    assert.equal(await activeOption(), 'Cohere Coral', 'arrows reach the last provider')
    const last = await page.locator('.switcher__option--selected').evaluate((el) => {
      const r = el.getBoundingClientRect()
      const list = el.closest('.switcher__list').getBoundingClientRect()
      return r.top >= list.top - 1 && r.bottom <= list.bottom + 1
    })
    assert.equal(last, true, 'highlighted option scrolled into view')
    if (process.env.GLAIA_E2E_ARTIFACTS) {
      await mkdir(process.env.GLAIA_E2E_ARTIFACTS, { recursive: true })
      const png = await app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'))
        return (await w.capturePage()).toPNG().toString('base64')
      })
      await writeFile(path.join(process.env.GLAIA_E2E_ARTIFACTS, `switcher-${theme}-200.png`), Buffer.from(png, 'base64'))
    }
    await page.keyboard.press('Escape')
    await switcher().waitFor({ state: 'detached' })
  }
  await page.evaluate(() => window.glaia.settings.update({ theme: 'system', zoomFactor: 1 }))
})
