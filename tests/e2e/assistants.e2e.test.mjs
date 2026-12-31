/**
 * An AI assistant and the open app: the person allows it in Settings, copies
 * the configuration, and the assistant's server started with it changes the
 * sidebar and shows a provider. Provider pages are served locally, no network.
 * Run: npm run build && xvfb-run -a npm run test:e2e:assistants
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const { startAssistantServer } = createRequire(import.meta.url)('./mcpClient.cjs')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const mainEntry = process.env.GLAIA_E2E_MAIN || path.join(root, 'out', 'main', 'index.js')
let app
let page
let dir
let config
let assistant

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-assistants-'))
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
    for (const name of ['chatgpt', 'gemini', 'claude', 'biblioteca']) {
      session.fromPartition(`persist:provider.${name}.default`).protocol.handle('https', () =>
        new Response(`<!doctype html><html><body><h1>${name}</h1></body></html>`, { headers: { 'content-type': 'text/html' } }))
    }
  })
})

after(async () => {
  assistant?.kill()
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

const settingsDialog = () => page.getByRole('dialog', { name: 'Impostazioni', exact: true })
const openSettings = async () => {
  await page.getByRole('button', { name: 'Apri impostazioni', exact: true }).click()
  await settingsDialog().waitFor()
}
const sidebar = () => page.locator('.sidebar .provider-row__select').evaluateAll((els) => els.map((el) => el.textContent.trim()))
const active = () => page.locator('.sidebar [aria-current="page"]').textContent().catch(() => null)

test('assistants are off until the person lets them in, and the configuration can be copied', async () => {
  await openSettings()
  const access = settingsDialog().getByLabel('Cosa può fare')
  assert.equal(await access.inputValue(), 'off')
  assert.equal(await settingsDialog().getByRole('button', { name: 'Copia' }).count(), 0)
  await access.selectOption('read')
  const code = settingsDialog().getByRole('region', { name: 'Configurazione da copiare' })
  await code.waitFor()
  assert.match(await code.textContent(), /^claude mcp add --scope user glaia /)
  await settingsDialog().getByLabel('Assistente da collegare').selectOption('codex')
  assert.match(await code.textContent(), /^\[mcp_servers\.glaia\]\ncommand = /)
  await settingsDialog().getByLabel('Assistente da collegare').selectOption('json')
  await settingsDialog().getByRole('button', { name: 'Copia' }).click()
  await settingsDialog().getByRole('button', { name: 'Copiata' }).waitFor()
  config = JSON.parse(await app.evaluate(({ clipboard }) => clipboard.readText())).mcpServers.glaia
  assert.deepEqual(config, JSON.parse(await code.textContent()).mcpServers.glaia)
  // Long lines scroll inside their box, not in the dialog.
  assert.equal(await settingsDialog().evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await page.keyboard.press('Escape')
})

test('an assistant that may read sees the catalog and nothing else', async () => {
  assistant = startAssistantServer(config)
  assert.deepEqual(await assistant.tools(), ['list_providers', 'get_provider'])
  const [text] = await assistant.call('list_providers')
  assert.equal(JSON.parse(text).length, 18)
  await assert.rejects(assistant.call('add_provider', { name: 'X', url: 'https://x.example/' }), /Unknown tool/)
})

test('an assistant that may change the catalog is followed by the open sidebar', async () => {
  await openSettings()
  await settingsDialog().getByLabel('Cosa può fare').selectOption('write')
  // The same server: a choice in Settings counts at once.
  await poll(async () => (await assistant.tools()).includes('open_provider'), 'writing tools offered')
  await assistant.call('add_provider', { name: 'Biblioteca', url: 'https://biblioteca.example.org/' })
  await page.keyboard.press('Escape')
  await poll(async () => (await sidebar()).at(-1) === 'Biblioteca', 'the new provider is in the sidebar')
  const ids = JSON.parse((await assistant.call('list_providers'))[0]).map(({ id }) => id)
  await assistant.call('reorder_providers', { ids: [ids.at(-1), ...ids.slice(0, -1)] })
  await poll(async () => (await sidebar())[0] === 'Biblioteca', 'the sidebar follows the new order')
  await assistant.call('update_provider', { id: 'biblioteca', name: 'Biblioteca civica' })
  await poll(async () => (await sidebar())[0] === 'Biblioteca civica', 'the sidebar follows the new name')
})

test('open_provider shows the provider, and waits for an open dialog to close', async () => {
  assert.deepEqual(await assistant.call('open_provider', { id: 'gemini' }), ['Glaia shows Gemini.'])
  await poll(async () => (await active()) === 'Gemini', 'Gemini is shown')
  await openSettings()
  await assistant.call('open_provider', { id: 'biblioteca' })
  await page.waitForTimeout(300)
  assert.equal(await active(), 'Gemini', 'the dialog is left alone')
  await settingsDialog().waitFor()
  await page.keyboard.press('Escape')
  await poll(async () => (await active()) === 'Biblioteca civica', 'the provider is shown after the dialog')
})

test('a new address from an assistant waits for Home: the page in use is not taken away', async () => {
  const address = () => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.map((view) => view.webContents.getURL()).find((url) => url.startsWith('https:')))
  await assistant.call('update_provider', { id: 'biblioteca', url: 'https://biblioteca.example.org/novita' })
  await page.waitForTimeout(400)
  assert.equal(await address(), 'https://biblioteca.example.org/')
  await page.getByRole('button', { name: 'Torna alla pagina iniziale del provider', exact: true }).click()
  await poll(async () => (await address()) === 'https://biblioteca.example.org/novita', 'Home opens the new address')
})

test('another open copy of Glaia is followed when it changes what assistants may do', async () => {
  const file = path.join(dir, 'Glaia', 'settings.json')
  const allow = async (assistantAccess) => writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), assistantAccess }))
  await allow('read')
  await openSettings()
  await poll(async () => (await settingsDialog().getByLabel('Cosa può fare').inputValue()) === 'read', 'the dialog shows the new choice')
  await settingsDialog().getByLabel('Tema').selectOption('dark')
  await poll(async () => JSON.parse(await readFile(file, 'utf8')).theme === 'dark', 'the theme is saved')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).assistantAccess, 'read')
  await allow('write')
  await poll(async () => (await settingsDialog().getByLabel('Cosa può fare').inputValue()) === 'write', 'and the next one')
  await page.keyboard.press('Escape')
})

test('what the person does in the app and what the assistant does live together', async () => {
  await page.locator('.sidebar').getByRole('button', { name: 'ChatGPT', exact: true }).focus()
  await page.keyboard.press('Alt+ArrowDown')
  await poll(async () => JSON.parse((await assistant.call('list_providers'))[0]).findIndex(({ id }) => id === 'chatgpt') === 2, 'the assistant sees the order chosen by the person')
  const saved = JSON.parse(await readFile(path.join(dir, 'Glaia', 'providers.catalog.json'), 'utf8')).providers
  assert.equal(saved.length, 19)
  assert.deepEqual((await readdir(path.join(dir, 'Glaia'))).filter((name) => /lock|tmp|request/.test(name)), [])
})

test('a note the assistant writes while the person edits the provider stays', async () => {
  await page.locator('.sidebar').getByRole('button', { name: 'Dettagli del provider Gemini', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Modifica', exact: true }).click()
  const name = page.getByRole('dialog').getByLabel('Nome provider', { exact: true })
  await name.fill('Gemini di casa')
  await assistant.call('update_provider', { id: 'gemini', description: 'Per le ricerche' })
  await page.waitForTimeout(400)
  assert.equal(await name.inputValue(), 'Gemini di casa', 'what the person was writing is left alone')
  await page.getByRole('dialog').getByRole('button', { name: 'Salva modifiche', exact: true }).click()
  await poll(async () => (await sidebar()).includes('Gemini di casa'), 'the new name is in the sidebar')
  const { description } = JSON.parse((await assistant.call('get_provider', { id: 'gemini' }))[0])
  assert.equal(description, 'Per le ricerche')
})

test('taking the access back ends the server', async () => {
  await openSettings()
  await settingsDialog().getByLabel('Cosa può fare').selectOption('off')
  await page.keyboard.press('Escape')
  await assert.rejects(assistant.tools(), /The server ended/)
  assert.equal(await assistant.exited, 1)
  assert.match(assistant.stderr(), /Settings > AI assistants/)
  assert.deepEqual(assistant.strangers, [])
  assistant = startAssistantServer(config)
  assert.equal(await assistant.exited, 1, 'and it does not start again')
})
