#!/usr/bin/env node
/**
 * Installs the finished deb with apt as a person would, starts Glaia from the
 * menu entry's command, removes the package and looks for leftovers.
 *
 *   xvfb-run -a node scripts/smoke-installed-deb.cjs            dist/glaia_v<version>.deb
 *   xvfb-run -a node scripts/smoke-installed-deb.cjs <program>  an app already installed or unpacked
 *
 * Meant for the CI machine, which is thrown away: the first form uses sudo.
 */
const fs = require('node:fs')
const net = require('node:net')
const { spawn, execFileSync } = require('node:child_process')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { version } = require('../package.json')

const COMMAND = '/usr/bin/glaia'
const LEFTOVERS = [COMMAND, '/etc/apparmor.d/glaia', '/opt/Glaia', '/usr/share/applications/glaia.desktop']
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

async function until(what, check, timeout) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await check()
    if (value) return value
    await pause(300)
  }
  throw new Error(`${what}: nothing after ${timeout / 1000} s`)
}

function freePort() {
  return new Promise((done, fail) => {
    const server = net.createServer().once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
}

/** One question to the page over the DevTools protocol. */
function evaluate(address, expression) {
  return new Promise((done, fail) => {
    const socket = new WebSocket(address)
    const timer = setTimeout(() => { socket.close(); fail(new Error('The window does not answer')) }, 10_000)
    socket.onerror = () => { clearTimeout(timer); fail(new Error('No connection to the window')) }
    socket.onopen = () =>
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
    socket.onmessage = ({ data }) => {
      clearTimeout(timer)
      socket.close()
      done(JSON.parse(data).result?.result?.value)
    }
  })
}

async function checkStart(program) {
  const home = fs.mkdtempSync(join(tmpdir(), 'glaia-installed-'))
  const port = await freePort()
  let output = ''
  const app = spawn(program, [`--remote-debugging-port=${port}`], {
    cwd: home,
    detached: true,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache') },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => { output = (output + chunk).slice(-4000) })
  const stopped = new Promise((done) => {
    app.once('error', (error) => done(error.message))
    app.once('exit', (code, signal) => done(code ?? signal))
  })
  let ended
  void stopped.then((how) => { ended = String(how) })
  try {
    await until('Main window', async () => {
      if (ended !== undefined) throw new Error(`Glaia stopped by itself: ${ended}`)
      const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((answer) => answer.json(), () => [])
      for (const page of pages.filter((item) => item.type === 'page')) {
        if (await evaluate(page.webSocketDebuggerUrl, "document.querySelector('.sidebar') !== null").catch(() => false)) return true
      }
      return false
    }, 90_000)
  } catch (error) {
    throw new Error(`${error.message}\n${output}`)
  } finally {
    if (ended === undefined) {
      process.kill(-app.pid, 'SIGTERM')
      if (!(await Promise.race([stopped.then(() => true), pause(10_000)]))) process.kill(-app.pid, 'SIGKILL')
    }
    await pause(500)
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
}

async function main(program) {
  if (program) return checkStart(resolve(program))
  const sudo = (...args) => execFileSync('sudo', args, { stdio: 'inherit' })
  sudo('apt-get', 'install', '-y', resolve(__dirname, `../dist/glaia_v${version}.deb`))
  try {
    await checkStart(COMMAND)
  } finally {
    sudo('apt-get', 'purge', '-y', 'glaia')
  }
  const left = LEFTOVERS.filter((path) => fs.existsSync(path))
  if (left.length > 0) throw new Error(`Left behind by the removal: ${left.join(', ')}`)
}

// Only a finished check is a success: Node also ends with 0 when a promise waits for nothing.
process.exitCode = 1
main(process.argv[2]).then(
  () => { process.exitCode = 0; console.log('Installed Glaia verified') },
  (error) => console.error(error),
)
