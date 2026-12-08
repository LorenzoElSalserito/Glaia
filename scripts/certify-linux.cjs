#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const assert = require('node:assert/strict')
const { inspectLinuxArtifact, prepareBaselines, run } = require('./lib/linux-certification.cjs')
const root = path.resolve(__dirname, '..')

async function display() {
  const local = path.join(root, 'build/tools/xvfb/usr/bin/Xvfb')
  const binary = process.env.GLAIA_XVFB || (fs.existsSync(local) ? local : 'Xvfb')
  const child = spawn(binary, ['-displayfd', '1', '-screen', '0', '4096x2304x24', '-nolisten', 'tcp', '-ac'], { stdio: ['ignore', 'pipe', 'ignore'] })
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Xvfb did not start')) }, 10000)
    child.once('error', (error) => { clearTimeout(timer); reject(new Error(`Install xvfb or set GLAIA_XVFB: ${error.message}`)) })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Xvfb exited: ${code}`)) })
    child.stdout.once('data', (data) => { clearTimeout(timer); resolve({ child, value: `:${String(data).trim()}` }) })
  })
}
async function main() {
  assert.equal(process.platform, 'linux', 'Linux certification requires a Linux host')
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')))
  const report = path.join(root, 'dist', `certification-${pkg.version}`)
  const work = path.join(root, 'build/certification')
  fs.rmSync(report, { recursive: true, force: true })
  fs.mkdirSync(report, { recursive: true })
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(work, { recursive: true })
  // Remove a previous success marker before doing any work.
  const certificate = path.join(report, 'result.json')
  fs.rmSync(certificate, { force: true })
  const targets = ['deb', 'rpm', 'AppImage'].map((ext) => {
    console.log(`[certify] inspecting ${ext}`)
    return inspectLinuxArtifact(root, ext, work)
  })
  assert.equal(new Set(targets.map((t) => t.archiveSha256)).size, 1, 'all formats ship identical application code')
  const baselines = await prepareBaselines(root, targets[0].payload, work, pkg.version)
  const manifest = { version: pkg.version, targets, baselines }
  const manifestFile = path.join(work, 'migration.json')
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2))
  console.log('[certify] native package-manager install/upgrade/remove in isolated roots')
  const installLog = fs.openSync(path.join(report, 'installation.log'), 'w')
  try {
    run('unshare', ['--user', '--map-root-user', '--mount', '--fork', process.execPath, 'scripts/test-linux-install.cjs', manifestFile],
      { cwd: root, stdio: ['ignore', installLog, installLog], timeout: 300000 })
  } finally { fs.closeSync(installLog) }
  const server = await display()
  const env = { ...process.env, DISPLAY: server.value, APPIMAGE_EXTRACT_AND_RUN: '1' }
  try {
    for (const target of targets) {
      console.log(`[certify] real GUI E2E: ${target.extension}`)
      const fd = fs.openSync(path.join(report, `${target.extension}-e2e.tap`), 'w')
      try {
        run(process.execPath, ['--test', 'tests/e2e/app.e2e.test.mjs'], { cwd: root,
          env: { ...env, GLAIA_E2E_EXECUTABLE: target.executable }, stdio: ['ignore', fd, fd], timeout: 180000 })
      } finally { fs.closeSync(fd) }
    }
    console.log('[certify] migration: previous releases -> DEB -> RPM -> AppImage')
    const fd = fs.openSync(path.join(report, 'migration.tap'), 'w')
    try {
      run(process.execPath, ['--test', 'tests/e2e/migration.e2e.test.mjs'], { cwd: root,
        env: { ...env, GLAIA_MIGRATION_MANIFEST: manifestFile }, stdio: ['ignore', fd, fd], timeout: 300000 })
    } finally { fs.closeSync(fd) }
  } finally { server.child.kill() }
  // DEB finalization and native RPM creation happen after builder metadata.
  // Recompute hashes so published update metadata never points at stale bytes.
  const yaml = require('js-yaml')
  const updateFile = path.join(root, 'dist/latest-linux.yml')
  const update = yaml.load(fs.readFileSync(updateFile, 'utf8'))
  update.files = targets.map((target) => {
    const old = update.files.find((item) => item.url === path.basename(target.file)) || {}
    return { ...old, url: path.basename(target.file),
      sha512: require('node:crypto').createHash('sha512').update(fs.readFileSync(target.file)).digest('base64'),
      size: fs.statSync(target.file).size }
  })
  const appImage = update.files.find((file) => file.url.endsWith('.AppImage'))
  update.path = appImage.url
  update.sha512 = appImage.sha512
  fs.writeFileSync(updateFile, yaml.dump(update))
  fs.writeFileSync(path.join(report, 'SHA256SUMS'), targets.map((t) => `${t.sha256}  ${path.basename(t.file)}\n`).join(''))
  const testCounts = Object.fromEntries([...targets.map((target) => `${target.extension}-e2e.tap`), 'migration.tap'].map((name) => {
    const log = fs.readFileSync(path.join(report, name), 'utf8')
    const pass = Number(log.match(/# pass (\d+)/)?.[1])
    assert.ok(pass > 0 && /# fail 0/.test(log) && /# skipped 0/.test(log), `complete passing test report: ${name}`)
    return [name, pass]
  }))
  fs.writeFileSync(path.join(report, 'REPORT.md'), [
    `# Certificazione Linux Glaia ${pkg.version}`,
    '',
    `E2E: ${targets.map((target) => `${target.extension} ${testCounts[`${target.extension}-e2e.tap`]}`).join(', ')}; migrazione: ${testCounts['migration.tap']} scenari passati.`,
    'Installazione, upgrade, verifica payload e rimozione DEB/RPM passati in namespace e database isolati.',
    `Versioni sorgenti precedenti: ${baselines.map((baseline) => `${baseline.version} (${baseline.ref})`).join(', ')}.`,
    'Conservati impostazioni, provider e partizioni, cookie, localStorage e IndexedDB, anche passando DEB → RPM → AppImage.',
    'AppImage avviata realmente con extract-and-run, senza FUSE. GUI verificata da 800×600 a 4K con tutti sei livelli zoom.',
    '',
    'Limiti: runtime su host Linux x64; package manager con dipendenze disabilitate nelle root vuote. Non è una verifica di tutti i risolutori di dipendenze Fedora/Debian.',
    'Baseline app ricostruite dal codice Git e dalle stesse versioni delle dipendenze/runtime, non scaricate come installer firmati. Fixture di installazione create per testare anche il vecchio postun RPM che elimina il launcher.',
    'Test Electron eseguiti con --no-sandbox nel laboratorio isolato. I pacchetti nativi configurano chrome-sandbox per l’installazione normale.',
    'Lintian: gate senza errori/warning non giustificati; eccezioni incluse e commentate solo per /opt e librerie/simboli originali Electron. RPM: digest, struttura, dipendenze dichiarate, installazione e rpm -V verificati; pacchetti non firmati.',
    '',
    'result.json e SHA256SUMS identificano esattamente gli artefatti verificati. Log TAP e installation.log contengono le prove.',
    '',
  ].join('\n'))
  fs.writeFileSync(certificate, JSON.stringify({ tests: testCounts, status: 'passed', date: new Date().toISOString(),
    version: pkg.version, node: process.version, platform: `${process.platform}-${process.arch}`,
    scope: 'Extracted DEB/RPM runtimes and actual AppImage extract-and-run on the build host; previous application code reconstructed from git using the same Electron runtime. Not a native distro dependency solver certification.',
    baselines: baselines.map(({ version, ref }) => ({ version, ref })),
    artifacts: targets.map(({ extension, sha256, archiveSha256 }) => ({ extension, sha256, archiveSha256 })) }, null, 2))
  fs.rmSync(path.join(root, 'scripts/.release-pending.json'), { force: true })
  console.log(`[certify] PASSED: ${report}`)
}
main().catch((error) => { console.error(`[certify] FAILED: ${error.stack}\nSee dist/certification-<version>/ for detailed logs.`); process.exitCode = 1 })
