#!/usr/bin/env node
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const linux = process.argv.includes('--linux') || process.platform === 'linux'
function execute(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Release step failed (${result.status})`)
}
try {
  if (linux) {
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version
    for (const name of ['result.json', 'REPORT.md']) fs.rmSync(path.join(root, 'dist', `certification-${version}`, name), { force: true })
    for (const tool of ['dpkg', 'dpkg-deb', 'dpkg-query', 'fakeroot', 'rpmbuild', 'rpm', 'rpm2cpio', 'cpio', 'desktop-file-validate', 'lintian', 'unshare', 'tar', 'ldd']) {
      const check = spawnSync('sh', ['-c', 'command -v "$1"', 'check-tool', tool], { stdio: 'ignore' })
      if (check.status !== 0) throw new Error(`Missing Linux build/certification tool: ${tool}. See README.md.`)
    }
  }
  // RPM is generated natively from the finalized DEB by afterAllArtifactBuild.
  // Legacy FPM in electron-builder 24 cannot build RPM with modern rpmbuild.
  execute([require.resolve('electron-builder/out/cli/cli.js'), ...(linux ? ['--linux', 'deb', 'AppImage'] : []), '--publish', 'never'])
  if (linux) execute(['scripts/certify-linux.cjs'])
} catch (error) { console.error(error.message); process.exitCode = 1 }
