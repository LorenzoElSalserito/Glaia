import { promises as fs, realpathSync } from 'fs'
import { join } from 'path'
import type { AssistantLaunch } from '../shared/contracts'

const SERVER_FILE = 'glaia-mcp.cjs'

interface AssistantServerOptions {
  /** The server file shipped with the app. */
  source: string
  /** Folder of the app's profile, which never moves. */
  userDataDir: string
  /** Where Glaia keeps its catalog and settings. */
  dataDir: string
  execPath: string
  /** Path of the AppImage the app runs from, when it does. */
  appImage?: string | undefined
}

/**
 * Puts this version's server in a fixed place and returns its path: an
 * AppImage is mounted somewhere else at every start, so an assistant cannot
 * use the copy inside the app.
 */
export async function installAssistantServer(options: AssistantServerOptions): Promise<string> {
  const folder = join(options.userDataDir, 'mcp')
  const target = join(folder, SERVER_FILE)
  const source = await fs.readFile(options.source)
  const current = await fs.readFile(target).catch(() => null)
  if (current?.equals(source)) return target
  await fs.mkdir(folder, { recursive: true })
  // Through a second file: an assistant starting the server now never reads half of it.
  const temp = `${target}.${process.pid}.tmp`
  await fs.writeFile(temp, source)
  await fs.rename(temp, target)
  return target
}

/**
 * Where the system denies user namespaces (Ubuntu 24.04 and later) the starter
 * inside an AppImage puts `--no-sandbox` before everything else, which Node
 * mode refuses. It leaves the arguments alone when it finds the option already
 * there: after the server file it only reaches the server, which ignores it.
 */
const APPIMAGE_ARGUMENTS = ['--no-sandbox']

/**
 * The AppImage this very program runs from. A program started by another
 * AppImage inherits its variables: they count only when the program is inside
 * the folder they name.
 */
export function ownAppImage({ env, execPath }: { env: NodeJS.ProcessEnv; execPath: string }): string | undefined {
  if (!env['APPDIR']) return undefined
  let folder = env['APPDIR']
  try {
    // The temporary folder may be a link; the program's own path never holds one.
    folder = realpathSync(folder)
  } catch {
    // The folder of another program, already closed.
  }
  return execPath.startsWith(`${folder}/`) ? env['APPIMAGE'] : undefined
}

/** How an assistant starts the server: Glaia's own executable in Node mode, so nothing else has to be installed. */
export async function assistantLaunch(options: AssistantServerOptions): Promise<AssistantLaunch> {
  return {
    command: options.appImage ?? options.execPath,
    args: [await installAssistantServer(options), ...(options.appImage ? APPIMAGE_ARGUMENTS : [])],
    env: { ELECTRON_RUN_AS_NODE: '1', GLAIA_DATA_DIR: options.dataDir },
    platform: process.platform,
  }
}
