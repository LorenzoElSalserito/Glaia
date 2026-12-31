#!/usr/bin/env node
// Native spec avoids the legacy FPM buildroot override broken by RPM 4.20.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { run } = require('./lib/linux-certification.cjs')
const meta = require('./lib/release-meta')
function buildRpm(deb, options = {}) {
  const pkg = meta.readJson(meta.paths.packageJson)
  if (options.version) pkg.version = options.version
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'glaia-rpm-'))
  try {
    const payload = path.join(work, 'payload')
    run('dpkg-deb', ['-x', deb, payload])
    fs.writeFileSync(path.join(payload, 'opt/Glaia/resources/package-type'), 'rpm')
    fs.rmSync(path.join(payload, 'usr/share/lintian'), { recursive: true, force: true })
    fs.mkdirSync(path.join(payload, 'usr/share/licenses/glaia'), { recursive: true })
    fs.copyFileSync(meta.paths.license, path.join(payload, 'usr/share/licenses/glaia/LICENSE'))
    fs.rmSync(path.join(payload, 'usr/share/doc/glaia/copyright'), { force: true })
    for (const name of ['BUILD', 'BUILDROOT', 'RPMS', 'SOURCES', 'SPECS', 'SRPMS']) fs.mkdirSync(path.join(work, name))
    const source = path.join(work, 'SOURCES/payload.tar')
    run('tar', ['-cf', source, '-C', payload, '.'])
    const names = run('find', [payload, '-type', 'f', '-printf', '/%P\n']).trim().split('\n').sort()
    const files = names.map((name) => {
      if (name.endsWith('/chrome-sandbox')) return `%attr(4755,root,root) ${name}`
      if (name.startsWith('/etc/')) return `%config(noreplace) ${name}`
      if (name.endsWith('/LICENSE')) return `%license ${name}`
      if (name.startsWith('/usr/share/doc/')) return `%doc ${name}`
      return name
    })
    // RPM removes only the folders it owns.
    const folders = run('find', [payload, '-path', '*/opt/Glaia*', '-type', 'd', '-printf', '%%dir /%P\n']).trim().split('\n').sort()
    function script(name) {
      return fs.readFileSync(path.join(meta.paths.repoRoot, `scripts/linux/${name}.tpl`), 'utf8')
        .replaceAll('${executable}', options.program || 'glaia').replaceAll('${sanitizedProductName}', 'Glaia')
    }
    const spec = `# Preserve upstream Electron binaries byte-for-byte.\n%global __os_install_post %{nil}\n%global _build_id_links none\nName: glaia\nVersion: ${pkg.version}\nRelease: 1\nSummary: ${pkg.build.linux.synopsis}\nLicense: AGPL-3.0-only\nURL: ${pkg.homepage}\nVendor: ${pkg.author.name}\nPackager: ${pkg.author.name} <${pkg.author.email}>\nBuildArch: x86_64\nAutoReqProv: no\nSource0: payload.tar\n${pkg.build.rpm.depends.map((dep) => `Requires: ${dep}`).join('\n')}\n\n%description\n${pkg.build.linux.description}\n\n%prep\n\n%build\n\n%install\nmkdir -p "%{buildroot}"\ntar -xf "%{SOURCE0}" -C "%{buildroot}"\n\n%post\n${script('after-install')}\n%postun\n${options.legacyRemove || script('after-remove')}\n%posttrans\n${script('after-install')}\n%files\n%defattr(-,root,root,0755)\n${folders.join('\n')}\n%dir /usr/share/doc/glaia\n%dir /usr/share/licenses/glaia\n${files.join('\n')}\n\n%changelog\n* ${new Date().toDateString()} ${pkg.author.name} <${pkg.author.email}> - ${pkg.version}-1\n- Versioned release; data and provider profiles preserved on upgrade.\n`
    const specFile = path.join(work, 'SPECS/glaia.spec')
    fs.writeFileSync(specFile, spec)
    run('rpmbuild', ['-bb', '--define', `_topdir ${work}`, '--define', '_binary_filedigest_algorithm 8', '--define', `_binary_payload ${options.payloadCompression || 'w6.xzdio'}`, specFile])
    const file = options.output || path.join(meta.paths.repoRoot, 'dist', `glaia_v${pkg.version}.rpm`)
    fs.copyFileSync(path.join(work, 'RPMS/x86_64', `glaia-${pkg.version}-1.x86_64.rpm`), file)
    console.log(`[build-rpm] ${file}`)
    return file
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
}
if (require.main === module) { try { buildRpm(process.argv[2]) } catch (error) { console.error(error.stack); process.exitCode = 1 } }
module.exports = { buildRpm }
