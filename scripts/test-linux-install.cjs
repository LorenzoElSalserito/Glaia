#!/usr/bin/env node
// Called inside an unprivileged user+mount namespace. No host package database is used.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { run, sha } = require('./lib/linux-certification.cjs')
const { buildRpm } = require('./build-rpm.cjs')
const manifest = JSON.parse(fs.readFileSync(process.argv[2]))
const work = path.dirname(process.argv[2])
const baseline = manifest.baselines[0]
function copyBinary(root, file) {
  const files = new Set([file])
  const result = run('ldd', [file])
  for (const match of result.matchAll(/(?:=>\s+)?(\/[^\s]+)\s+\(/g)) files.add(match[1])
  for (const source of files) {
    const target = path.join(root, source)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target)
    fs.chmodSync(target, 0o755)
  }
}
function prepareRoot(name) {
  const root = path.join(work, `install-${name}`)
  fs.mkdirSync(root)
  for (const directory of ['bin', 'usr/bin', 'usr/share/applications', 'etc/alternatives', 'var/lib/dpkg/alternatives', 'var/lib/rpm', 'tmp', 'dev', 'home/test/Documents/Glaia']) fs.mkdirSync(path.join(root, directory), { recursive: true })
  fs.writeFileSync(path.join(root, 'dev/null'), '')
  fs.writeFileSync(path.join(root, 'var/lib/dpkg/status'), '')
  for (const command of ['/bin/sh', '/bin/chmod', '/bin/ln', '/bin/rm', '/bin/mkdir', '/usr/bin/readlink', '/usr/bin/update-alternatives']) copyBinary(root, command)
  fs.writeFileSync(path.join(root, 'home/test/Documents/Glaia/sentinel'), 'user data must survive upgrade and removal')
  return root
}
function assertLauncher(root, name = 'glaia') {
  let file = path.join(root, 'usr/bin', name)
  for (let i = 0; i < 5 && fs.lstatSync(file).isSymbolicLink(); i++) {
    const target = fs.readlinkSync(file)
    file = path.isAbsolute(target) ? path.join(root, target) : path.resolve(path.dirname(file), target)
  }
  assert.equal(file, path.join(root, 'opt/Glaia', name))
  // One command only: after an update the first name is gone.
  if (name === 'glaia') for (const old of ['usr/bin/glaia-desktop', 'opt/Glaia/glaia-desktop']) assert.ok(!fs.lstatSync(path.join(root, old), { throwIfNoEntry: false }), `${old} left behind`)
  assert.ok(fs.statSync(file).isFile())
}
function assertData(root) {
  assert.equal(fs.readFileSync(path.join(root, 'home/test/Documents/Glaia/sentinel'), 'utf8'), 'user data must survive upgrade and removal')
}
const deb = manifest.targets.find((target) => target.extension === 'deb')
const rpm = manifest.targets.find((target) => target.extension === 'rpm')
const previous = path.join(work, 'previous-deb')
run('dpkg-deb', ['-R', deb.file, previous])
const control = path.join(previous, 'DEBIAN/control')
fs.writeFileSync(control, fs.readFileSync(control, 'utf8').replace(/^Version: .*$/m, `Version: ${baseline.version}`))
fs.copyFileSync(path.join(path.dirname(baseline.executable), 'resources/app.asar'), path.join(previous, 'opt/Glaia/resources/app.asar'))
// Until 0.2.2 the program and its command were called glaia-desktop.
const OLD = 'glaia-desktop'
fs.renameSync(path.join(previous, 'opt/Glaia/glaia'), path.join(previous, 'opt/Glaia', OLD))
for (const script of ['postinst', 'prerm']) {
  const file = path.join(previous, 'DEBIAN', script)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^program='glaia'$/m, `program='${OLD}'`).replaceAll('/opt/Glaia/glaia', `/opt/Glaia/${OLD}`))
}
const oldDeb = path.join(work, 'previous.deb')
run('dpkg-deb', ['--build', '--root-owner-group', '-Zgzip', '-z1', previous, oldDeb])
const oldRpm = buildRpm(oldDeb, { version: baseline.version, output: path.join(work, 'previous.rpm'), payloadCompression: 'w1.gzdio', program: OLD,
  // Reproduce the old fallback postun that removes the new launcher on upgrade.
  legacyRemove: '#!/bin/sh\nrm -f /usr/bin/glaia-desktop\n' })
const env = { ...process.env, PATH: '/usr/sbin:/usr/bin:/sbin:/bin' }
const debRoot = prepareRoot('deb')
for (const file of [oldDeb, deb.file]) {
  run('dpkg', ['--root', debRoot, '--force-depends', '--install', file], { env })
  assertLauncher(debRoot, file === oldDeb ? OLD : 'glaia')
  assertData(debRoot)
}
assert.equal(run('dpkg-query', ['--admindir', path.join(debRoot, 'var/lib/dpkg'), '-W', '-f=${Version}', 'glaia']), manifest.version)
assert.equal(sha(path.join(debRoot, 'opt/Glaia/resources/app.asar')), deb.archiveSha256)
run('dpkg', ['--root', debRoot, '--purge', 'glaia'], { env })
assertData(debRoot)
assert.ok(!fs.existsSync(path.join(debRoot, 'opt/Glaia/glaia')))
console.log('PASS DEB: install -> upgrade -> purge; launcher, version, payload and user data verified')
const rpmRoot = prepareRoot('rpm')
const args = ['--root', rpmRoot, '--dbpath', '/var/lib/rpm']
run('rpm', [...args, '--initdb'], { env })
run('rpm', [...args, '-i', '--nodeps', oldRpm], { env })
assertLauncher(rpmRoot, OLD)
run('rpm', [...args, '-U', '--nodeps', rpm.file], { env })
assertLauncher(rpmRoot)
assertData(rpmRoot)
assert.equal(run('rpm', [...args, '-q', '--qf', '%{VERSION}', 'glaia']), manifest.version)
assert.equal(sha(path.join(rpmRoot, 'opt/Glaia/resources/app.asar')), rpm.archiveSha256)
run('rpm', [...args, '-V', '--nodeps', 'glaia'], { env })
run('rpm', [...args, '-e', '--nodeps', 'glaia'], { env })
assertData(rpmRoot)
assert.ok(!fs.existsSync(path.join(rpmRoot, 'opt/Glaia/glaia')))
console.log('PASS RPM: install -> upgrade after legacy postun -> verify -> remove; launcher and data retained')
console.log('Dependency solving intentionally disabled in empty test roots; ELF dependencies checked separately on host.')
