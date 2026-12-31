const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')

const VERSION = '2026-07-28'
const META = {
  'io.modelcontextprotocol/protocolVersion': VERSION,
  'io.modelcontextprotocol/clientInfo': { name: 'glaia-e2e', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

/**
 * Starts an MCP server from the configuration Glaia gives to assistants, with
 * nothing else of this process' environment but what a desktop app has.
 */
function startAssistantServer({ command, args, env }) {
  const { PATH, HOME, USERPROFILE, SystemRoot, TEMP, TMPDIR } = process.env
  const base = Object.fromEntries(Object.entries({ PATH, HOME, USERPROFILE, SystemRoot, TEMP, TMPDIR }).filter(([, value]) => value))
  const child = spawn(command, args, { env: { ...base, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
  const waiting = new Map()
  const strangers = []
  let stderr = ''
  let nextId = 1
  child.stderr.on('data', (chunk) => (stderr += String(chunk)))
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message = null
    try {
      message = JSON.parse(line)
    } catch {
      // Kept below: only protocol messages may come out.
    }
    const resolve = message && waiting.get(message.id)
    if (!resolve) return strangers.push(line)
    waiting.delete(message.id)
    resolve(message)
  })
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)))
  const failed = new Promise((_, reject) => child.on('error', reject))
  failed.catch(() => {})

  const send = (method, params) => {
    const id = nextId++
    const answer = new Promise((resolve) => waiting.set(id, resolve))
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    return Promise.race([
      answer,
      failed,
      exited.then((code) => Promise.reject(new Error(`The server ended (${code}): ${stderr}`))),
    ])
  }
  const modern = (method, params = {}) => send(method, { ...params, _meta: META })
  return {
    exited,
    /** Lines on the output that answer no request: always none. */
    strangers,
    stderr: () => stderr,
    /** A request as in the versions that open with `initialize`. */
    legacy: send,
    modern,
    tools: async () => (await modern('tools/list')).result.tools.map((tool) => tool.name),
    async call(name, args = {}) {
      const { result, error } = await modern('tools/call', { name, arguments: args })
      if (error) throw new Error(error.message)
      const text = result.content.map((item) => item.text)
      if (result.isError) throw new Error(text.join('\n'))
      return text
    },
    close() {
      child.stdin.end()
      return exited
    },
    kill: () => child.kill(),
  }
}

module.exports = { VERSION, startAssistantServer }
