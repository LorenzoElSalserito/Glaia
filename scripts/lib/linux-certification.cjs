const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const asar = require('@electron/asar')

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} failed (${result.status}): ${result.stderr || result.stdout}`)
  return result.stdout
}
function sha(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }
function inspectLinuxArtifact(root, extension, work) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')))
  const file = path.join(root, 'dist', `glaia_v${pkg.version}.${extension}`)
  assert.ok(fs.statSync(file).size > 1024 * 1024, 'artifact is not empty')
  const destination = path.join(work, extension)
  fs.mkdirSync(destination, { recursive: true })
  let payload, desktop, metadata
  if (extension === 'deb') {
    metadata = run('dpkg-deb', ['-f', file])
    assert.match(metadata, /^Package: glaia$/m)
    assert.ok(metadata.includes(`Version: ${pkg.version}\n`))
    assert.match(metadata, /^Architecture: amd64$/m)
    assert.match(metadata, /libc6 \(>= 2\.28\)/)
    run('dpkg-deb', ['-R', file, destination])
    run('md5sum', ['--quiet', '-c', path.join(destination, 'DEBIAN/md5sums')], { cwd: destination })
    assert.match(fs.readFileSync(path.join(destination, 'usr/share/doc/glaia/copyright'), 'utf8'), /END OF TERMS AND CONDITIONS/)
    const scripts = ['postinst', 'prerm'].map((name) => fs.readFileSync(path.join(destination, 'DEBIAN', name), 'utf8'))
    assert.match(scripts[0], /set -eu/)
    assert.match(scripts[1], /0\|remove\|purge/)
    payload = path.join(destination, 'opt/Glaia')
    desktop = path.join(destination, 'usr/share/applications/glaia.desktop')
  } else if (extension === 'rpm') {
    const db = path.join(work, 'rpm-query')
    run('rpm', ['--dbpath', db, '--initdb'])
    const rpm = (args) => run('rpm', ['--dbpath', db, ...args])
    metadata = rpm( ['-qp', '--qf', '%{NAME}\n%{VERSION}\n%{ARCH}\n%{LICENSE}\n', file])
    assert.equal(metadata, `glaia\n${pkg.version}\nx86_64\nAGPL-3.0-only\n`)
    rpm(['-K', '--nosignature', file])
    assert.match(rpm(['-qp', '--requires', file]), /glibc >= 2\.28/)
    assert.match(rpm(['-qp', '--scripts', file]), /0\|remove\|purge/)
    // Positional shell parameter, never interpolate paths into shell source.
    run('bash', ['-o', 'pipefail', '-c', 'rpm2cpio "$1" | cpio -idm --quiet', 'extract-rpm', file], { cwd: destination })
    payload = path.join(destination, 'opt/Glaia')
    desktop = path.join(destination, 'usr/share/applications/glaia.desktop')
    // FPM must not claim ownership of distribution-owned top-level directories.
    const names = rpm(['-qpl', file]).trim().split('\n')
    for (const forbidden of ['/usr', '/usr/bin', '/usr/share', '/opt']) assert.ok(!names.includes(forbidden), `RPM owns ${forbidden}`)
  } else {
    const magic = fs.readFileSync(file).subarray(0, 11)
    assert.equal(magic.subarray(0, 4).toString('hex'), '7f454c46')
    assert.equal(magic.subarray(8, 11).toString('hex'), '414902', 'type-2 AppImage')
    assert.ok(fs.statSync(file).mode & 0o111, 'AppImage executable')
    run(file, ['--appimage-extract'], { cwd: destination, stdio: ['ignore', 'ignore', 'pipe'] })
    payload = path.join(destination, 'squashfs-root')
    desktop = path.join(payload, 'glaia.desktop')
    metadata = fs.readFileSync(desktop, 'utf8')
  }
  run('desktop-file-validate', [desktop])
  const icon = extension === 'AppImage' ? path.join(payload, 'glaia.png') : path.join(destination, 'usr/share/icons/hicolor/256x256/apps/glaia.png')
  assert.ok(fs.statSync(icon).size > 0, 'the icon named by the desktop entry is in the theme')
  const desktopText = fs.readFileSync(desktop, 'utf8')
  assert.match(desktopText, /^Icon=glaia$/m)
  const resources = path.join(payload, 'resources')
  if (extension !== 'AppImage') assert.equal(fs.readFileSync(path.join(resources, 'package-type'), 'utf8'), extension)
  const archive = path.join(resources, 'app.asar')
  const manifest = JSON.parse(asar.extractFile(archive, 'package.json').toString())
  assert.equal(manifest.version, pkg.version)
  assert.equal(manifest.name, 'glaia')
  assert.equal(sha(path.join(resources, 'LICENSE.glaia.txt')), sha(path.join(root, 'LICENSE')))
  assert.ok(fs.existsSync(path.join(payload, 'LICENSE.electron.txt')))
  assert.ok(fs.existsSync(path.join(payload, 'LICENSES.chromium.html')))
  const executable = path.join(payload, 'glaia')
  assert.ok(fs.statSync(executable).mode & 0o111)
  const libraries = run('ldd', [executable])
  assert.ok(!libraries.includes('not found'), 'host resolves runtime libraries')
  return { extension, file, payload, executable: extension === 'AppImage' ? file : executable,
    extractedExecutable: executable, archive, sha256: sha(file), archiveSha256: sha(archive), metadata }
}

async function prepareBaselines(root, runtime, work, currentVersion) {
  const versions = new Set()
  const baselines = []
  // The last commit of a version, not the one that raised it: the built files may have followed later.
  const commits = run('git', ['log', '--format=%H', '-100', '--', 'package.json', 'out'], { cwd: root }).trim().split('\n')
  for (const ref of commits) {
    const pkg = JSON.parse(run('git', ['show', `${ref}:package.json`], { cwd: root }))
    if (pkg.version === currentVersion || versions.has(pkg.version)) continue
    versions.add(pkg.version)
    const destination = path.join(work, `baseline-${pkg.version}`)
    fs.cpSync(runtime, destination, { recursive: true })
    const source = path.join(work, `source-${pkg.version}`)
    asar.extractAll(path.join(destination, 'resources/app.asar'), source)
    fs.rmSync(path.join(source, 'out'), { recursive: true, force: true })
    const tar = spawnSync('git', ['archive', ref, 'out', 'package.json'], { cwd: root, maxBuffer: 32 * 1024 * 1024 })
    if (tar.status !== 0) throw new Error('Cannot reconstruct previous release from git')
    run('tar', ['-x', '-C', source], { input: tar.stdout })
    const current = JSON.parse(fs.readFileSync(path.join(root, 'package.json')))
    assert.deepEqual(pkg.dependencies, current.dependencies, 'historical runtime dependencies must match; supply an original baseline if changed')
    const oldLock = JSON.parse(run('git', ['show', `${ref}:package-lock.json`], { cwd: root }))
    const currentLock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json')))
    for (const [name, entry] of Object.entries(currentLock.packages)) {
      if (name && (!entry.dev || name === 'node_modules/electron')) {
        assert.equal(oldLock.packages[name]?.version, entry.version, `historical runtime version must match: ${name}`)
      }
    }
    await asar.createPackage(source, path.join(destination, 'resources/app.asar'))
    fs.rmSync(source, { recursive: true, force: true })
    baselines.push({ version: pkg.version, ref, executable: path.join(destination, 'glaia') })
    if (baselines.length === 2) break
  }
  assert.ok(baselines.length, 'Git history must include a previous release for migration certification')
  return baselines
}
module.exports = { run, sha, inspectLinuxArtifact, prepareBaselines }
