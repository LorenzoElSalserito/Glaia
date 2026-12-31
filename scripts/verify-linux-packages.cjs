#!/usr/bin/env node
/**
 * Reads the finished deb, rpm and AppImage against the rules of Debian, Ubuntu, Fedora and Red Hat: every library
 * declared, license and application card in place, icons in the standard sizes, hooks that survive an upgrade,
 * digests a current RPM accepts, an AppImage that needs no FUSE library.
 *
 *   node scripts/verify-linux-packages.cjs [file …]     without files, the packages of this version in dist
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const meta = require('./lib/release-meta')
const { APP_ID, ICON_SIZES } = require('./linux-files.cjs')
const { DEBIAN, older, requirementsOf, run } = require('./lib/linux-libraries.cjs')

const pkg = meta.readJson(meta.paths.packageJson)
const NAME = pkg.build.linux.executableName
const APP = `opt/${pkg.build.productName}`
/** Lintian speaks of packages Debian builds itself: these do not apply to an app that lives in /opt with its own runtimes. */
const NOT_FOR_US = ['dir-or-file-in-opt', 'embedded-library', 'unstripped-binary-or-object']

function attempt(problems, work) {
  try { work() } catch (error) { problems.push(error.message) }
}

/** The parts every format shares. `root` is the unpacked package, `app` the folder of the program in it. */
function common(root, app, desktop, problems) {
  const at = (file) => path.join(root, file)
  const card = `usr/share/metainfo/${APP_ID}.metainfo.xml`
  attempt(problems, () => run('desktop-file-validate', [at(desktop)]))
  const entry = fs.readFileSync(at(desktop), 'utf8')
  if (!entry.includes(`\nIcon=${NAME}\n`)) problems.push('the desktop entry must name the icon, not a file')
  if (!fs.existsSync(at(card))) problems.push(`missing ${card}`)
  else {
    attempt(problems, () => run('appstreamcli', ['validate', '--no-net', at(card)]))
    if (!fs.readFileSync(at(card), 'utf8').includes(`<release version="${pkg.version}"`)) problems.push(`the application card does not list ${pkg.version}`)
  }
  for (const size of ICON_SIZES) {
    const icon = `usr/share/icons/hicolor/${size}x${size}/apps/${NAME}.png`
    if (!fs.existsSync(at(icon))) problems.push(`missing ${icon}`)
    else if (fs.readFileSync(at(icon)).readUInt32BE(16) !== size) problems.push(`${icon} is not ${size} pixels wide`)
  }
  if (app !== root && !fs.existsSync(path.join(app, 'resources/apparmor-profile'))) problems.push('no AppArmor profile: Ubuntu 24.04 and later stop the app')
  if (app !== root && !fs.existsSync(path.join(app, 'chrome-sandbox'))) problems.push('no chrome-sandbox: the installation stops when it sets its permissions')
  if (fs.existsSync(path.join(app, 'usr')) && app !== root) problems.push('files of the AppImage in the program folder')
}

/** Who installs the package gives Chromium its sandbox: the setuid helper, and the AppArmor profile where one is asked for. */
function sandbox(hooks, problems) {
  if (!/chmod 4755 "\$folder\/chrome-sandbox"/.test(hooks)) problems.push('the installation leaves chrome-sandbox without its permissions')
  if (!/apparmor_parser --replace/.test(hooks)) problems.push('the installation does not load the AppArmor profile')
}

function checkDeb(file, work) {
  const problems = []
  const root = path.join(work, 'deb')
  run('dpkg-deb', ['-R', file, root])
  const field = (name) => run('dpkg-deb', ['-f', file, name]).trim()
  const app = path.join(root, APP)
  common(root, app, `usr/share/applications/${NAME}.desktop`, problems)
  const { libraries, glibc } = requirementsOf(app)
  const depends = field('Depends').split(/\s*[,|]\s*/).map((item) => item.replace(/\s*\(.*$/, ''))
  for (const [library, program] of libraries) {
    const names = DEBIAN[library]
    if (!names) problems.push(`${program} needs ${library}: bundle it or add its package`)
    else for (const name of names) if (!depends.includes(name)) problems.push(`Depends lacks ${name} (${library}, for ${program})`)
  }
  const declared = /\blibc6 \(>= ([\d.]+)\)/.exec(field('Depends'))?.[1] || '0'
  if (older(declared, glibc)) problems.push(`the programs need glibc ${glibc}, Depends says ${declared}`)
  sandbox(fs.readFileSync(path.join(root, 'DEBIAN/postinst'), 'utf8'), problems)
  const copyright = fs.readFileSync(path.join(root, `usr/share/doc/${pkg.name}/copyright`), 'utf8')
  if (!copyright.includes('END OF TERMS AND CONDITIONS')) problems.push('the copyright file lacks the text of the license')
  attempt(problems, () => run('lintian', ['--fail-on', 'error', '--suppress-tags', NOT_FOR_US.join(','), file]))
  return problems
}

function checkRpm(file, work) {
  const problems = []
  const root = path.join(work, 'rpm')
  fs.mkdirSync(root)
  const query = (...args) => run('rpm', ['--dbpath', path.join(work, 'rpmdb'), '-qp', '--nosignature', ...args, file])
  run('sh', ['-c', 'rpm2cpio "$1" | cpio -idm --quiet', 'sh', file], { cwd: root })
  const app = path.join(root, APP)
  common(root, app, `usr/share/applications/${NAME}.desktop`, problems)
  const { libraries, glibc } = requirementsOf(app)
  const requires = query('--requires').split('\n').map((line) => line.trim())
  for (const [library, program] of libraries) {
    // The loader is part of glibc and RPM lists it without the (64bit) mark.
    if (library.startsWith('ld-linux')) continue
    const asked = library === 'libc.so.6' ? `libc.so.6(GLIBC_${glibc})(64bit)` : `${library}()(64bit)`
    if (!requires.includes(asked)) problems.push(`Requires lacks ${asked} (for ${program})`)
  }
  const [license, url, digest] = query('--queryformat', '%{LICENSE}\n%{URL}\n%{FILEDIGESTALGO}').split('\n')
  if (license !== pkg.license) problems.push(`License is ${license}, not ${pkg.license}`)
  if (!/^https:/.test(url)) problems.push(`URL is ${url}`)
  if (digest !== '8') problems.push('the digests of the files are not SHA-256')
  const hooks = query('--scripts')
  sandbox(hooks, problems)
  if (!/^posttrans\b/m.test(hooks)) problems.push('no script at the end of the transaction: an upgrade loses the command')
  if (!/0\|remove\|purge/.test(hooks)) problems.push('the removal script does not tell an upgrade from a removal')
  // RPM removes only the folders it owns: the others would stay behind, empty.
  const owned = query('--queryformat', '[%{FILEMODES:perms} %{FILENAMES}\n]').split('\n').filter((line) => line.startsWith('d'))
  const strays = run('find', [APP, 'usr/share/licenses/glaia', '-type', 'd'], { cwd: root }).trim().split('\n').filter((folder) => !owned.some((line) => line.endsWith(` /${folder}`)))
  if (strays.length) problems.push(`the package does not own ${strays.length} of its folders, such as /${strays[0]}`)
  return problems
}

function checkAppImage(file, work) {
  const problems = []
  const folder = path.join(work, 'appimage')
  fs.mkdirSync(folder)
  run(file, ['--appimage-extract'], { cwd: folder })
  const root = path.join(folder, 'squashfs-root')
  common(root, root, `${NAME}.desktop`, problems)
  const headers = run('objdump', ['-p', file])
  if (/NEEDED/.test(headers)) problems.push('the AppImage needs libraries of the system to open itself (FUSE 2)')
  return problems
}

function verify(files) {
  const checks = { '.deb': checkDeb, '.rpm': checkRpm, '.AppImage': checkAppImage }
  let failed = false
  for (const file of files) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'glaia-verify-'))
    try {
      const problems = checks[path.extname(file)](path.resolve(file), work)
      console.log(`[verify-linux] ${path.basename(file)}: ${problems.length ? '' : 'ok'}`)
      for (const problem of problems) console.error(`  - ${problem}`)
      failed ||= problems.length > 0
    } finally {
      fs.rmSync(work, { recursive: true, force: true })
    }
  }
  if (failed) throw new Error('the Linux packages do not follow the distribution rules')
}

if (require.main === module) {
  const files = process.argv.slice(2)
  const built = ['AppImage', 'deb', 'rpm'].map((ext) => path.join(meta.paths.repoRoot, 'dist', `${pkg.name}_v${pkg.version}.${ext}`))
  try { verify(files.length ? files : built) } catch (error) { console.error(`[verify-linux] ${error.message}`); process.exit(1) }
}
module.exports = { verify }
