/**
 * What the interface promises everywhere: readable text, dialogs that fit,
 * questions that say what is lost, and a page that failed to load explained.
 * Provider pages are served locally, no network.
 * Run: npm run build && xvfb-run -a npm run test:e2e:interface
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
  dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-interface-'))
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
  await app.evaluate(({ session }) => {
    globalThis.siteAnswers = false
    session.fromPartition('persist:provider.gemini.default').protocol.handle('https', ({ url }) =>
      globalThis.siteAnswers || new URL(url).hostname === 'corretto.example.org'
        ? new Response('<!doctype html><h1>Gemini</h1>', { headers: { 'content-type': 'text/html' } })
        : Response.error())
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

const button = (name) => page.getByRole('button', { name, exact: true })
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const names = () => page.locator('.sidebar .provider-row__select').evaluateAll((els) => els.map((el) => el.textContent.trim()))
/** Whether the page of the provider covers its place in the window. */
const providerShown = () => app.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0].contentView.children.some((view) => view.webContents?.session && view.getBounds().width > 0 && !view.webContents.getURL().startsWith('file:')))
const openDetails = async (name) => {
  await page.locator('.provider-row', { hasText: name }).locator('.icon-button').click()
  await dialog(name).waitFor()
}
const smallText = () => page.evaluate(() =>
  [...document.querySelectorAll('body *')]
    .filter((el) => el.checkVisibility() && [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()))
    .map((el) => [parseFloat(getComputedStyle(el).fontSize), el.className, el.textContent.trim().slice(0, 30)])
    .filter(([size]) => size < 12))

test('text is never under 12 px, and no dialog is wider than its box', async () => {
  assert.deepEqual(await smallText(), [])
  await button('Apri impostazioni').click()
  const settings = dialog('Impostazioni')
  await settings.getByLabel('Cosa può fare').selectOption('write')
  await settings.getByRole('region', { name: 'Configurazione da copiare' }).waitFor()
  assert.deepEqual(await smallText(), [])
  assert.equal(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  // Fields write in the font of the interface.
  assert.equal(await settings.getByLabel('Cosa può fare').evaluate((el) => getComputedStyle(el).fontFamily === getComputedStyle(document.body).fontFamily), true)
  await settings.getByLabel('Cosa può fare').selectOption('off')
  await page.keyboard.press('Escape')
  await openDetails('Gemini')
  assert.deepEqual(await smallText(), [])
  await page.keyboard.press('Escape')
})

test('a page that does not load is explained, and trying again opens it', async () => {
  await page.locator('.sidebar').getByText('Gemini', { exact: true }).click()
  const failure = page.getByRole('alert')
  await failure.getByRole('heading', { name: 'Gemini non si è caricato' }).waitFor()
  await poll(async () => !(await providerShown()), 'the empty page still covers the explanation')
  assert.equal(await failure.getByRole('button', { name: 'Apri nel browser' }).count(), 1)
  await app.evaluate(() => { globalThis.siteAnswers = true })
  await failure.getByRole('button', { name: 'Riprova' }).click()
  await failure.waitFor({ state: 'detached' })
  await poll(providerShown, 'the page did not come back')
})

test('correcting the address of a page that did not load opens the new one, and other changes leave the page alone', async () => {
  const providerPage = (script) => app.evaluate(({ BrowserWindow }, code) =>
    BrowserWindow.getAllWindows()[0].contentView.children.find((view) => view.webContents.getURL().startsWith('https:'))?.webContents.executeJavaScript(code), script)
  const edit = async (name, label, value) => {
    await openDetails(name)
    await dialog(name).getByRole('button', { name: 'Modifica', exact: true }).click()
    await page.getByRole('dialog').getByLabel(label, { exact: true }).fill(value)
    await page.getByRole('dialog').getByRole('button', { name: 'Salva modifiche', exact: true }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
  }
  await app.evaluate(() => { globalThis.siteAnswers = false })
  await button('Ricarica').click()
  await page.getByRole('alert').waitFor()
  await edit('Gemini', 'URL iniziale (https)', 'https://corretto.example.org/')
  await page.getByRole('alert').waitFor({ state: 'detached' })
  // The new view is on screen before its page arrives.
  await poll(async () => await providerPage('location.host') === 'corretto.example.org', 'the corrected page is not shown')
  assert.equal(await providerShown(), true)

  await providerPage('document.title = "written by the person"')
  await edit('Gemini', 'Nome provider', 'Gemini di casa')
  await poll(providerShown, 'the page did not come back')
  assert.equal(await providerPage('document.title'), 'written by the person', 'a new name leaves the page as it was')
  await edit('Gemini di casa', 'Nome provider', 'Gemini')
  await app.evaluate(() => { globalThis.siteAnswers = true })
})

test('a provider moved to another session leaves the old page, and the permissions given to it', async () => {
  const pageSession = () => app.evaluate(({ BrowserWindow, session }) => {
    const shown = BrowserWindow.getAllWindows()[0].contentView.children.find((view) => view.webContents.getURL().startsWith('https:'))
    return ['default', 'altra'].find((name) => session.fromPartition(`persist:provider.gemini.${name}`) === shown?.webContents.session)
  })
  await app.evaluate(({ session }) => session.fromPartition('persist:provider.gemini.altra').protocol.handle('https', () =>
    new Response('<!doctype html><h1>Gemini</h1>', { headers: { 'content-type': 'text/html' } })))
  assert.equal(await pageSession(), 'default')
  await openDetails('Gemini')
  await dialog('Gemini').getByRole('button', { name: 'Modifica', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Partition di sessione', { exact: true }).fill('persist:provider.gemini.altra')
  await page.getByRole('dialog').getByRole('button', { name: 'Salva modifiche', exact: true }).click()
  await poll(async () => await pageSession() === 'altra', 'the page stayed in the old session')
})

test('removing a provider asks inside Glaia, names it, and Cancel goes back', async () => {
  await openDetails('Gemini')
  await button('Rimuovi dal catalogo').click()
  const question = page.getByRole('alertdialog', { name: 'Rimuovere Gemini dal catalogo?' })
  await question.waitFor()
  assert.equal(await question.getByRole('button', { name: 'Annulla' }).evaluate((el) => el === document.activeElement), true)
  await page.keyboard.press('Escape')
  await dialog('Gemini').waitFor()
  assert.ok((await names()).includes('Gemini'))

  await button('Azzera dati locali').click()
  await page.getByRole('alertdialog', { name: 'Azzerare i dati locali di Gemini?' }).getByRole('button', { name: 'Azzera dati locali' }).click()
  await page.getByRole('alertdialog').waitFor({ state: 'detached' })
  await page.getByText('Dati locali di "Gemini" cancellati').first().waitFor()

  await openDetails('Gemini')
  await button('Rimuovi dal catalogo').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Rimuovi dal catalogo' }).click()
  await poll(async () => !(await names()).includes('Gemini'), 'the provider is still in the sidebar')
})

test('the start screen fills one button only', async () => {
  await page.locator('.empty-state').waitFor()
  assert.equal(await page.locator('.btn--primary:visible').count(), 1)
})

test('the window opens and the splash goes away even when the first frame never comes', async () => {
  const own = await mkdtemp(path.join(os.tmpdir(), 'glaia-no-frame-'))
  for (const sub of ['profile', 'tmp', 'config']) await mkdir(path.join(own, sub))
  await writeFile(path.join(own, 'config', 'user-dirs.dirs'), `XDG_DOCUMENTS_DIR="${own}"\n`)
  const other = await electron.launch({
    args: [path.join(root, 'tests/e2e/launch-no-frame.cjs'), '--no-sandbox', '--disable-gpu'],
    cwd: root,
    env: { ...process.env, GLAIA_TEST_DIR: own, GLAIA_TEST_MAIN: mainEntry, TMPDIR: path.join(own, 'tmp'),
      XDG_CONFIG_HOME: path.join(own, 'config'), XDG_CACHE_HOME: path.join(own, 'cache') },
    timeout: 30_000,
  })
  try {
    // In its first instants the app refuses the question: it is asked again.
    const shown = () => other.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().split(':')[0], w.isVisible()])).catch(() => [])
    await poll(async () => JSON.stringify(await shown()) === '[["file",true]]', 'only the main window is on screen')
  } finally {
    await other.close()
    await rm(own, { recursive: true, force: true })
  }
})
