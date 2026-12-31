/**
 * Entry of `out/main/mcp/glaia-mcp.cjs`, the MCP server an AI assistant starts:
 *   ELECTRON_RUN_AS_NODE=1 GLAIA_DATA_DIR=<Documents/Glaia> <Glaia> glaia-mcp.cjs
 *
 * It opens no window, no port and no connection: requests come on its input
 * and answers leave on its output. It works only while Settings allow it.
 */
import { version } from '../../package.json'
import { readAssistantAccess } from './access'
import { CatalogTools } from './catalogTools'
import { McpServer, ToolError } from './protocol'
import { serveStdio } from './stdio'

const INSTRUCTIONS =
  'The catalog of AI providers in the sidebar of Glaia: names, addresses and order. ' +
  'Pages, conversations, cookies and sessions of the providers are never available. ' +
  'Tools that change the catalog or show a provider are offered only when the person allows it in Glaia.'

const log = (text: string) => process.stderr.write(`[Glaia MCP] ${text}\n`)

async function run(): Promise<number> {
  const dataDir = process.env.GLAIA_DATA_DIR
  if (!dataDir) {
    log('Copy the configuration again from Glaia, Settings > AI assistants.')
    return 2
  }
  const access = () => readAssistantAccess(dataDir)
  const notAllowed = () => log('Glaia does not let assistants in: turn this on in Settings > AI assistants.')
  if ((await access()) === null) {
    notAllowed()
    return 1
  }

  // The assistant went away without closing the input first: nobody is left to answer.
  process.stdout.on('error', () => process.exit(0))

  const tools = new CatalogTools(dataDir)
  const server = new McpServer({
    info: { name: 'glaia', title: 'Glaia', version },
    instructions: INSTRUCTIONS,
    tools: async () =>
      tools.list(await access()).map((tool) => ({
        ...tool,
        run: async (args) => {
          // The permission may have been taken back while the request waited.
          if (!tools.list(await access()).some(({ name }) => name === tool.name)) {
            throw new ToolError('The person turned this off in Glaia.')
          }
          return tool.run(args)
        },
      })),
    onFailure: (error) => log(error instanceof Error ? (error.stack ?? error.message) : String(error)),
  })
  const end = await serveStdio({
    input: process.stdin,
    output: process.stdout,
    server,
    allowed: async () => (await access()) !== null,
  })
  if (end === 'refused') notAllowed()
  // Answers still on their way out: ending the process now would cut the last one.
  await new Promise<void>((sent) => process.stdout.write('', () => sent()))
  return end === 'refused' ? 1 : 0
}

run().then(
  (code) => process.exit(code),
  (error: unknown) => {
    log(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
)
