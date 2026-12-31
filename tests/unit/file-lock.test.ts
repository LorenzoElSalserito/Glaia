import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { withFileLock } from '../../src/main/fileLock'

let dir: string
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glaia-lock-'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await fs.rm(dir, { recursive: true, force: true })
})

it('two that find the lock of a process that ended do not work together', async () => {
  const lock = path.join(dir, 'file.lock')
  await fs.writeFile(lock, '')
  const old = new Date(Date.now() - 60_000)
  await fs.utimes(lock, old, old)
  // Each removal is a little later than the one before: the second would find the lock the first has just taken.
  const rm = fs.rm
  let removals = 0
  vi.spyOn(fs, 'rm').mockImplementation(async (...args) => {
    await wait(20 * removals++)
    return rm(...args)
  })
  let working = 0
  let together = 0
  const work = async () => {
    together = Math.max(together, ++working)
    await wait(80)
    working--
  }
  await Promise.all([withFileLock(lock, work), withFileLock(lock, work)])
  expect(together).toBe(1)
  expect(await fs.readdir(dir)).toEqual([])
})
