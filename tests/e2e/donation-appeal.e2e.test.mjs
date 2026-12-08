/**
 * End-to-end checks for the monthly donation appeal.
 *
 * The clock comes from GLAIA_E2E_NOW, honoured only under tests/e2e/launch.cjs.
 * Run: npm run build && xvfb-run -a npm run test:e2e:appeal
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

async function freshDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'glaia-appeal-'))
  for (const sub of ['profile', 'tmp', 'config', 'Glaia']) await mkdir(path.join(dir, sub))
  await writeFile(path.join(dir, 'config', 'user-dirs.dirs'), `XDG_DOCUMENTS_DIR="${dir}"\n`)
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

const appealState = async (dir) => JSON.parse(await readFile(path.join(dir, 'Glaia', 'donation-appeal.json'), 'utf8'))
const dialog = (page) => page.getByRole('dialog', { name: 'Glaia resta libera grazie a chi la usa' })

async function assertNoAppeal(page) {
  // The check runs right after settings load: give it time before asserting absence.
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.appeal').count(), 0, 'appeal not shown')
}

after(async () => {
  await close()
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

test('installed on 31 December: no appeal that day, appeal on the first launch of 1 January', async () => {
  const dir = await freshDir()
  let page = await launch(dir, '2026-12-31T22:00:00')
  await assertNoAppeal(page)
  assert.equal((await appealState(dir)).lastMonth, '2026-12')
  await close()

  page = await launch(dir, '2027-01-01T08:30:00')
  await dialog(page).waitFor()
  assert.equal((await appealState(dir)).lastMonth, '2027-01', 'month recorded as soon as the appeal shows')
  await close()

  page = await launch(dir, '2027-01-01T09:00:00')
  await assertNoAppeal(page)
  await close()
})

test('appeal is keyboard operable, traps focus and closes with Escape or "Non ora"', async () => {
  const dir = await freshDir()
  await writeFile(path.join(dir, 'Glaia', 'donation-appeal.json'), JSON.stringify({ schemaVersion: '1.0', lastMonth: '2026-11' }))
  const page = await launch(dir, '2026-12-01T09:00:00')
  await dialog(page).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'appeal__scroll', 'focus starts on the message, not on a payment button')
  const visited = new Set()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    visited.add(await page.evaluate(() => document.activeElement?.closest('.appeal') ? 'inside' : 'outside'))
  }
  assert.deepEqual([...visited], ['inside'], 'Tab never leaves the dialog')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.appeal').count(), 0)
  await close()

  await writeFile(path.join(dir, 'Glaia', 'donation-appeal.json'), JSON.stringify({ schemaVersion: '1.0', lastMonth: '2026-11' }))
  const again = await launch(dir, '2026-12-02T09:00:00')
  await dialog(again).waitFor()
  await again.getByRole('button', { name: 'Non ora', exact: true }).click()
  assert.equal(await again.locator('.appeal').count(), 0)
  await close()
})

test('amount buttons open PayPal through the main process and show thanks', async () => {
  const dir = await freshDir()
  await writeFile(path.join(dir, 'Glaia', 'donation-appeal.json'), JSON.stringify({ schemaVersion: '1.0', lastMonth: '2026-11' }))
  const page = await launch(dir, '2026-12-01T09:00:00')
  await app.evaluate(({ shell }) => {
    globalThis.__opened = []
    shell.openExternal = async (url) => { globalThis.__opened.push(url) }
  })
  await dialog(page).waitFor()
  await page.locator('.appeal__amount--suggested').click()
  await page.getByRole('heading', { name: 'Grazie di cuore' }).waitFor()
  assert.deepEqual(await app.evaluate(() => globalThis.__opened), ['https://www.paypal.com/paypalme/lorenzodemarco92/10EUR'])
  const rejected = await page.evaluate(async () => {
    try { await window.glaia.app.donate(7); return false } catch { return true }
  })
  assert.equal(rejected, true, 'amounts outside the list are refused')
  await page.getByRole('button', { name: 'Torna a Glaia', exact: true }).click()
  assert.equal(await page.locator('.appeal').count(), 0)
  await close()
})

test('appeal fits small and common windows at every zoom, in both themes', async () => {
  for (const [width, height] of [[800, 600], [1280, 820]]) for (const theme of ['light', 'dark']) {
    for (const zoomFactor of [0.25, 1, 1.5, 2]) {
      const dir = await freshDir()
      await writeFile(path.join(dir, 'Glaia', 'settings.json'), JSON.stringify({ schemaVersion: '1.0', theme, zoomFactor }))
      await writeFile(path.join(dir, 'Glaia', 'donation-appeal.json'), JSON.stringify({ schemaVersion: '1.0', lastMonth: '2026-11' }))
      const page = await launch(dir, '2026-12-01T09:00:00')
      await app.evaluate(({ BrowserWindow }, [width, height]) => {
        BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).setContentSize(width, height)
      }, [width, height])
      await dialog(page).waitFor()
      await page.waitForTimeout(300)
      const layout = await page.locator('.appeal').evaluate((el) => {
        const r = el.getBoundingClientRect()
        const footer = el.querySelector('.appeal__footer').getBoundingClientRect()
        return {
          inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
          footerVisible: footer.bottom <= innerHeight + 1 && footer.top >= 0,
          horizontal: el.scrollWidth > el.clientWidth + 1,
        }
      })
      assert.deepEqual(layout, { inside: true, footerVisible: true, horizontal: false }, `${width}x${height} ${theme} @ ${zoomFactor}`)
      if (process.env.GLAIA_E2E_ARTIFACTS) {
        await mkdir(process.env.GLAIA_E2E_ARTIFACTS, { recursive: true })
        const png = await app.evaluate(async ({ BrowserWindow }) => {
          const w = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'))
          return (await w.capturePage()).toPNG().toString('base64')
        })
        await writeFile(path.join(process.env.GLAIA_E2E_ARTIFACTS, `appeal-${width}x${height}-${theme}-${zoomFactor * 100}.png`), Buffer.from(png, 'base64'))
      }
      await close()
    }
  }
})
