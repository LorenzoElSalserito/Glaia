import { promises as fs, watch } from 'fs'
import { basename, dirname, join } from 'path'
import { OPEN_REQUEST_FILE, OpenRequestSchema } from '../shared/openRequest'

/** Takes away the request to show a provider and returns its id; null when there is none, or it makes no sense. */
export async function takeOpenRequest(dataDir: string): Promise<string | null> {
  const file = join(dataDir, OPEN_REQUEST_FILE)
  try {
    const raw = await fs.readFile(file, 'utf8')
    await fs.rm(file)
    return OpenRequestSchema.parse(JSON.parse(raw)).providerId
  } catch {
    return null
  }
}

/** Follows what the assistants' server and other open copies of Glaia write in the data folder. */
export function watchDataFolder(
  { catalog, settings }: { catalog: string; settings: string },
  on: { catalog: () => void; settings: () => void; openRequest: () => void; error: (error: unknown) => void }
): void {
  watch(dirname(catalog), (_event, name) => {
    if (name === basename(catalog)) on.catalog()
    else if (name === basename(settings)) on.settings()
    else if (name === OPEN_REQUEST_FILE) on.openRequest()
  }).on('error', on.error)
}
