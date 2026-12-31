#!/usr/bin/env node
/**
 * What the Linux packages carry besides the app: the card shown by software centers (AppStream) and the copyright
 * file with the whole license.
 */
const fs = require('node:fs')
const path = require('node:path')
const meta = require('./lib/release-meta')

const APP_ID = 'io.github.lorenzoelsalserito.Glaia'
const OUTPUT = path.join(meta.paths.repoRoot, 'build', 'linux-files')
const RELEASES = 10
/** The sizes of the hicolor theme: desktops do not look in the folders of the larger pictures. */
const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512]
const pkg = meta.readJson(meta.paths.packageJson)
const texts = meta.readJson(path.join(__dirname, 'linux', 'appstream-texts.json'))

const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const lang = (code) => (code === 'en' ? '' : ` xml:lang="${code}"`)

function metainfo() {
  const languages = Object.keys(texts)
  const releases = meta.readHistory().releases.slice(0, RELEASES)
    .map(({ version, date }) => `    <release version="${version}" date="${meta.isoDate(new Date(date))}"/>`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${APP_ID}</id>
  <metadata_license>CC0-1.0</metadata_license>
  <project_license>${pkg.license}</project_license>
  <name>Glaia</name>
${languages.map((code) => `  <summary${lang(code)}>${xml(texts[code].summary)}</summary>`).join('\n')}
  <developer id="io.github.lorenzoelsalserito">
    <name>${xml(pkg.author.name)}</name>
  </developer>
  <description>
${languages.map((code) => `    <p${lang(code)}>${xml(texts[code].description)}</p>`).join('\n')}
  </description>
  <launchable type="desktop-id">glaia.desktop</launchable>
  <icon type="stock">glaia</icon>
  <categories>
    <category>Office</category>
  </categories>
  <url type="homepage">${pkg.homepage}</url>
  <url type="bugtracker">${pkg.homepage}/issues</url>
  <content_rating type="oars-1.1"/>
  <releases>
${releases.join('\n')}
  </releases>
</component>
`
}

/** Debian Policy 12.5: a license missing from /usr/share/common-licenses, as the AGPL is, must be in this file as a whole. */
function copyright({ author, homepage = pkg.homepage }) {
  const holder = `${author.name} <${author.email}>`
  const body = fs.readFileSync(meta.paths.license, 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n').map((line) => (line.trim() ? ` ${line.trimEnd()}` : ' .'))
  return [
    'Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/',
    'Upstream-Name: glaia', `Upstream-Contact: ${holder}`, `Source: ${homepage}`, '',
    'Files: *', `Copyright: 2026 ${holder}`, `License: ${pkg.license}`, ...body, '',
  ].join('\n')
}

if (require.main === module) {
  fs.mkdirSync(OUTPUT, { recursive: true })
  fs.writeFileSync(path.join(OUTPUT, `${APP_ID}.metainfo.xml`), metainfo())
  console.log(`[linux-files] ${path.relative(meta.paths.repoRoot, OUTPUT)}`)
}
module.exports = { APP_ID, ICON_SIZES, metainfo, copyright }
