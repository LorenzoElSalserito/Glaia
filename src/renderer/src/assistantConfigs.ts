/** Ready-to-paste configurations that let an AI assistant start Glaia's server. */
import type { AssistantLaunch } from '../../shared/contracts'

export type AssistantFormat = 'claude' | 'codex' | 'json'

/** One word of a terminal command. */
function shellWord(word: string, platform: string): string {
  if (/^[\w@%+=:,./-]+$/.test(word)) return word
  if (platform !== 'win32') return `'${word.replace(/'/g, `'\\''`)}'`
  // Windows paths never contain a double quote. A backslash before the closing one would escape
  // it, and PowerShell reads `$` and the backtick inside double quotes.
  const path = word.replace(/\\+$/, '$&$&')
  return /[$`]/.test(path) ? `'${path.replace(/'/g, "''")}'` : `"${path}"`
}

export function assistantConfig(format: AssistantFormat, { command, args, env, platform }: AssistantLaunch): string {
  if (format === 'claude') {
    const variables = Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`])
    return ['claude', 'mcp', 'add', '--scope', 'user', 'glaia', ...variables, '--', command, ...args]
      .map((word) => shellWord(word, platform))
      .join(' ')
  }
  if (format === 'codex') {
    // A TOML basic string is written like a JSON one.
    const pairs = Object.entries(env).map(([key, value]) => `${key} = ${JSON.stringify(value)}`)
    return [
      '[mcp_servers.glaia]',
      `command = ${JSON.stringify(command)}`,
      `args = [${args.map((arg) => JSON.stringify(arg)).join(', ')}]`,
      `env = { ${pairs.join(', ')} }`,
    ].join('\n')
  }
  return JSON.stringify({ mcpServers: { glaia: { command, args, env } } }, null, 2)
}
