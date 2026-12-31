import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { assistantConfig } from '../../src/renderer/src/assistantConfigs'

const launch = {
  command: "/opt/Glaia d'Ada/glaia",
  args: ['/home/ada/.config/glaia/mcp/glaia-mcp.cjs'],
  env: { ELECTRON_RUN_AS_NODE: '1', GLAIA_DATA_DIR: '/home/ada/My Documents/Glaia' },
  platform: 'linux',
}
const variables = ['-e', 'ELECTRON_RUN_AS_NODE=1', '-e', 'GLAIA_DATA_DIR=/home/ada/My Documents/Glaia']

describe('assistant configurations', () => {
  it.skipIf(process.platform === 'win32')('gives Claude Code a command the shell reads as it was meant', () => {
    const { stdout } = spawnSync('sh', ['-c', assistantConfig('claude', launch).replace(/^claude/, `printf '%s\\n'`)], { encoding: 'utf8' })
    expect(stdout.trimEnd().split('\n')).toEqual(['mcp', 'add', '--scope', 'user', 'glaia', ...variables, '--', launch.command, ...launch.args])
  })

  it('quotes Windows paths for PowerShell and the command prompt', () => {
    const windows = { ...launch, platform: 'win32', command: 'C:\\Program Files\\Glaia\\Glaia.exe', args: ['C:\\Users\\A$a\\glaia-mcp.cjs'] }
    expect(assistantConfig('claude', windows)).toContain(`-- "C:\\Program Files\\Glaia\\Glaia.exe" 'C:\\Users\\A$a\\glaia-mcp.cjs'`)
  })

  it('gives Codex TOML and the others JSON', () => {
    expect(assistantConfig('codex', launch).split('\n')).toEqual([
      '[mcp_servers.glaia]',
      `command = "/opt/Glaia d'Ada/glaia"`,
      'args = ["/home/ada/.config/glaia/mcp/glaia-mcp.cjs"]',
      'env = { ELECTRON_RUN_AS_NODE = "1", GLAIA_DATA_DIR = "/home/ada/My Documents/Glaia" }',
    ])
    const { command, args, env } = launch
    expect(JSON.parse(assistantConfig('json', launch))).toEqual({ mcpServers: { glaia: { command, args, env } } })
  })
})
