const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { startAssistantServer } = require('../../tests/e2e/mcpClient.cjs')

const SERVER = 'out/main/mcp/glaia-mcp.cjs'

/**
 * Starts the packaged MCP server the way an AI assistant does: the packaged
 * program in Node mode runs the server file taken out of the app. It must
 * read the catalog, refuse to change it, and end once it is no longer allowed.
 * @param readServer gives the content of the server file of this package
 * @param appImage tries it as on a system that denies user namespaces (Ubuntu 24.04 and later)
 */
async function certifyAssistantServer(executable, readServer, { appImage = false } = {}) {
  const running = []
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'glaia assistant ')))
  try {
    const file = path.join(folder, 'glaia-mcp.cjs')
    fs.writeFileSync(file, readServer(SERVER))
    const launch = { command: executable, args: [file], env: { ELECTRON_RUN_AS_NODE: '1', GLAIA_DATA_DIR: folder } }
    if (appImage) {
      const denied = path.join(folder, 'denied')
      fs.mkdirSync(denied)
      fs.writeFileSync(path.join(denied, 'unshare'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
      launch.args.push('--no-sandbox')
      launch.env.PATH = `${denied}:${process.env.PATH}`
    }
    const allow = (assistantAccess) => fs.writeFileSync(path.join(folder, 'settings.json'), JSON.stringify({ schemaVersion: '1.0', assistantAccess }))
    const start = () => {
      const server = startAssistantServer(launch)
      running.push(server)
      return server
    }
    fs.writeFileSync(path.join(folder, 'providers.catalog.json'), JSON.stringify({ schemaVersion: '1.0', providers: [
      { schemaVersion: '1.0', id: 'claude', name: 'Claude', startUrl: 'https://claude.ai/', partition: 'persist:provider.claude.default' },
    ] }))

    allow('read')
    const reader = start()
    assert.deepEqual(await reader.tools(), ['list_providers', 'get_provider'])
    assert.equal(JSON.parse((await reader.call('list_providers'))[0])[0].name, 'Claude')
    await assert.rejects(reader.call('add_provider', { name: 'X', url: 'https://x.example/' }), /Unknown tool/)
    assert.equal(await reader.close(), 0)
    assert.deepEqual(reader.strangers, [])

    allow('off')
    assert.equal(await start().exited, 1, 'a server that is not allowed ends')
  } finally {
    for (const server of running) server.kill()
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

module.exports = { SERVER, certifyAssistantServer }
