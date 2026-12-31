import { promises as fs } from 'fs'
import { dirname } from 'path'

const WAIT_MS = 20
/** Longer than any change to a small file takes. */
const STALE_MS = 5000

/** A lock this old, or dated ahead because the clock was set back, was left by a process that ended. */
const isAbandoned = (lockPath: string) =>
  fs.stat(lockPath).then(({ mtimeMs }) => Math.abs(Date.now() - mtimeMs) > STALE_MS, () => false)

/**
 * Runs `work` while no other process holds `lockPath`. Glaia and the server it
 * offers to assistants change the same file: each reads it, changes it and
 * writes it back inside the lock, so no change is lost.
 */
export async function withFileLock<T>(lockPath: string, work: () => Promise<T>): Promise<T> {
  await fs.mkdir(dirname(lockPath), { recursive: true })
  for (;;) {
    try {
      await (await fs.open(lockPath, 'wx')).close()
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if (await isAbandoned(lockPath)) {
        // One process at a time takes it away: the next would remove the lock taken in the meantime.
        await withFileLock(`${lockPath}.abandoned`, async () => {
          if (await isAbandoned(lockPath)) await fs.rm(lockPath, { force: true })
        })
      } else await new Promise((resolve) => setTimeout(resolve, WAIT_MS))
    }
  }
  try {
    return await work()
  } finally {
    await fs.rm(lockPath, { force: true })
  }
}
