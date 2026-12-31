import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const meta = require('../../scripts/lib/release-meta')
const deb = require('../../scripts/deb-finalize')
const { DEBIAN, older, requirementsOf } = require('../../scripts/lib/linux-libraries.cjs')
const { APP_ID, ICON_SIZES, metainfo } = require('../../scripts/linux-files.cjs')
const { SERVER, certifyAssistantServer } = require('../../scripts/lib/certify-assistant-server.cjs')
const { version, desktopName, build } = meta.readJson(meta.paths.packageJson)
const electron = path.join(meta.paths.repoRoot, 'node_modules/electron/dist')
const linux = process.platform === 'linux' && fs.existsSync(path.join(electron, 'electron'))

test('deb and rpm declare every library Electron asks for', { skip: !linux }, () => {
  const { libraries, glibc } = requirementsOf(electron)
  const depends = build.deb.depends.flatMap((item) => item.split(' | '))
  for (const library of libraries.keys()) {
    assert.ok(DEBIAN[library], `${library} has no Debian package in the table`)
    for (const name of DEBIAN[library]) assert.ok(depends.some((item) => item.split(' ')[0] === name), `deb: ${name}`)
    if (!library.startsWith('ld-linux') && library !== 'libc.so.6') assert.ok(build.rpm.depends.includes(`${library}()(64bit)`), `rpm: ${library}`)
  }
  assert.ok(build.rpm.depends.includes(`libc.so.6(GLIBC_${glibc})(64bit)`))
  assert.ok(!older(/\(>= ([\d.]+)\)/.exec(build.deb.depends[0])[1], glibc))
})

test('the application card names this version and speaks both languages', () => {
  const card = metainfo()
  assert.ok(card.includes(`<release version="${version}"`))
  assert.ok(card.includes('<summary>') && card.includes('<summary xml:lang="it">'))
  assert.equal(build.linux.extraFiles[0].to, `usr/share/metainfo/${APP_ID}.metainfo.xml`)
})

test('the icons have the sizes of the theme, and the window belongs to its menu entry', () => {
  for (const size of ICON_SIZES) {
    assert.equal(fs.readFileSync(path.join(meta.paths.repoRoot, 'src/renderer/assets/linux-icons', `${size}x${size}.png`)).readUInt32BE(16), size)
  }
  assert.equal(desktopName, `${build.linux.executableName}.desktop`)
  assert.equal(build.linux.desktop.entry.StartupWMClass, build.linux.executableName)
})

test('the deb is described in English, never starting with the package name', () => {
  const [synopsis, ...extended] = deb.normalizeDescription(`${build.linux.synopsis}\n ${build.linux.description}`).split('\n')
  assert.ok(synopsis.length <= 80 && !/^glaia/i.test(synopsis))
  for (const line of extended) assert.ok(line.startsWith(' ') && line.length <= 80 && !/^ glaia/i.test(line), line)
})

test('Electron in Node mode runs the server for AI assistants', { skip: !linux || !fs.existsSync(path.join(meta.paths.repoRoot, SERVER)) }, () =>
  certifyAssistantServer(path.join(electron, 'electron'), (file) => fs.readFileSync(path.join(meta.paths.repoRoot, file))))
