#!/usr/bin/env node
/**
 * Starts the server for AI assistants from the app electron-builder has just
 * put in the installer. For Windows and macOS: Linux has certify-linux.cjs.
 */
const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')
const { certifyAssistantServer } = require('./lib/certify-assistant-server.cjs')

const dist = path.join(__dirname, '..', 'dist')

/** The only entry of `folder` that `wanted` accepts. */
function only(folder, wanted) {
  const found = fs.readdirSync(folder).filter(wanted)
  if (found.length !== 1) throw new Error(`Expected one match in ${folder}, found: ${found.join(', ') || 'none'}`)
  return path.join(folder, found[0])
}

/** Program and archive of the unpacked app. */
function unpackedApp(platform) {
  if (platform === 'darwin') {
    const app = only(only(dist, (name) => /^mac(-|$)/.test(name)), (name) => name.endsWith('.app'))
    const contents = path.join(app, 'Contents')
    return { executable: only(path.join(contents, 'MacOS'), () => true), archive: path.join(contents, 'Resources', 'app.asar') }
  }
  const [folder, program] = platform === 'win32' ? ['win-unpacked', 'glaia.exe'] : ['linux-unpacked', 'glaia']
  return { executable: path.join(dist, folder, program), archive: path.join(dist, folder, 'resources', 'app.asar') }
}

const { executable, archive } = unpackedApp(process.platform)
certifyAssistantServer(executable, (file) => asar.extractFile(archive, path.normalize(file))).then(
  () => console.log(`Server for AI assistants verified: ${executable}`),
  (error) => {
    console.error(error)
    process.exitCode = 1
  }
)
