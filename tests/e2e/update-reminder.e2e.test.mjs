/**
 * End-to-end checks for the six-monthly update reminder.
 *
 * The build date is baked in at build time, so the clock (GLAIA_E2E_NOW, only
 * under tests/e2e/launch.cjs) is set relative to today.
 * Run: npm run build && xvfb-run -a npm run test:e2e:update
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const mainEntry = process.env.GLAIA_E2E_MAIN || path.join(root, 'out', 'main', 'index.js')
const dirs = []
let app

const monthsFromNow = (months) => {
  const d = new Date()
  d.setMonth(d.getMonth() + months)
  return d.toISOString()
}

async function freshDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-update-'))
  for (const sub of ['profile', 'tmp', 'config', 'Glaia']) await mkdir(path.join(dir, sub))
  await writeFile(path.join(dir, 'config', 'user-dirs.dirs'), `XDG_DOCUMENTS_DIR="${dir}"\n`)
  // Keep the donation appeal quiet (a month "in the future" never shows): it
  // wins over the reminder, and these tests are about the reminder alone.
  await writeFile(path.join(dir, 'Glaia', 'donation-appeal.json'), JSON.stringify({ schemaVersion: '1.0', lastMonth: '2099-12' }))
  dirs.push(dir)
  return dir
}

async function launch(dir, now) {
  app = await electron.launch({
    args: [path.join(root, 'tests/e2e/launch.cjs'), '--no-sandbox', '--disable-gpu'],
    cwd: root,
    env: { ...process.env, GLAIA_TEST_DIR: dir, GLAIA_TEST_MAIN: mainEntry, GLAIA_E2E_NOW: now,
      TMPDIR: path.join(dir, 'tmp'), XDG_CONFIG_HOME: path.join(dir, 'config'), XDG_CACHE_HOME: path.join(dir, 'cache') },
    timeout: 30_000,
  })
  let page
  for (let i = 0; i < 100 && !page; i++) {
    page = app.windows().find((w) => w.url().startsWith('file:'))
    if (!page) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(page, 'main renderer opened')
  await page.locator('.sidebar').waitFor()
  return page
}

async function close() {
  await app?.close()
  app = null
}

const reminder = (page) => page.getByRole('dialog', { name: 'È ora di aggiornare Glaia' })
const appeal = (page) => page.getByRole('dialog', { name: 'Glaia resta libera grazie a chi la usa' })

after(async () => {
  await close()
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

test('a fresh build shows no update reminder', async () => {
  const dir = await freshDir()
  const page = await launch(dir, new Date().toISOString())
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.update').count(), 0)
  await close()
})

test('a build older than six months shows the reminder once, then again six months later', async () => {
  const dir = await freshDir()
  let page = await launch(dir, monthsFromNow(7))
  await reminder(page).waitFor()
  assert.match(await reminder(page).innerText(), /pagina delle release/)
  assert.ok(JSON.parse(await readFile(path.join(dir, 'Glaia', 'update-reminder.json'), 'utf8')).lastShownAt)
  await page.getByRole('button', { name: 'Più tardi', exact: true }).click()
  assert.equal(await page.locator('.update').count(), 0)
  await close()

  page = await launch(dir, monthsFromNow(8))
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.update').count(), 0, 'not again within six months')
  await close()

  page = await launch(dir, monthsFromNow(14))
  await reminder(page).waitFor()
  await page.keyboard.press('Escape')
  await close()
})

test('the release page opens only on request, through the main process', async () => {
  const dir = await freshDir()
  const page = await launch(dir, monthsFromNow(7))
  await app.evaluate(({ shell }) => {
    globalThis.__opened = []
    shell.openExternal = async (url) => { globalThis.__opened.push(url) }
  })
  await reminder(page).waitFor()
  assert.deepEqual(await app.evaluate(() => globalThis.__opened), [], 'nothing opened by itself')
  await page.getByRole('button', { name: 'Apri la pagina delle release', exact: true }).click()
  assert.deepEqual(await app.evaluate(() => globalThis.__opened), ['https://github.com/LorenzoElSalserito/Glaia/releases'])
  await page.getByRole('status').getByText('La pagina delle release si è aperta nel browser.').waitFor()
  await close()
})

test('one notice per startup: the donation appeal wins, the reminder waits for the next launch', async () => {
  const dir = await freshDir()
  await writeFile(path.join(dir, 'Glaia', 'donation-appeal.json'), JSON.stringify({ schemaVersion: '1.0', lastMonth: '2020-01' }))
  const now = monthsFromNow(7)
  let page = await launch(dir, now)
  await appeal(page).waitFor()
  assert.equal(await page.locator('.update').count(), 0, 'no reminder on top of the appeal')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.appeal').count(), 0, 'reminder not chained after the appeal')
  await assert.rejects(readFile(path.join(dir, 'Glaia', 'update-reminder.json'), 'utf8'), 'reminder not recorded')
  await close()

  page = await launch(dir, now)
  await reminder(page).waitFor()
  await close()
})

test('reminder fits 800x600 at 200% in both themes', async () => {
  for (const theme of ['light', 'dark']) {
    const dir = await freshDir()
    await writeFile(path.join(dir, 'Glaia', 'settings.json'), JSON.stringify({ schemaVersion: '1.0', theme, zoomFactor: 2 }))
    const page = await launch(dir, monthsFromNow(7))
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).setContentSize(800, 600)
    })
    await reminder(page).waitFor()
    await page.waitForTimeout(300)
    const layout = await page.locator('.update').evaluate((el) => {
      const r = el.getBoundingClientRect()
      const footer = el.querySelector('.appeal__footer').getBoundingClientRect()
      return { inside: r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, footer: footer.bottom <= innerHeight + 1,
        horizontal: el.scrollWidth > el.clientWidth + 1 }
    })
    assert.deepEqual(layout, { inside: true, footer: true, horizontal: false }, theme)
    if (process.env.GLAIA_E2E_ARTIFACTS) {
      await mkdir(process.env.GLAIA_E2E_ARTIFACTS, { recursive: true })
      const png = await app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'))
        return (await w.capturePage()).toPNG().toString('base64')
      })
      await writeFile(path.join(process.env.GLAIA_E2E_ARTIFACTS, `update-${theme}-200.png`), Buffer.from(png, 'base64'))
    }
    await close()
  }
})
