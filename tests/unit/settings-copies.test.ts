import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsManager } from '../../src/main/settings'
import { readAssistantAccess } from '../../src/mcp/access'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))

let dir: string
const open = async () => {
  const settings = new SettingsManager(path.join(dir, 'settings.json'))
  await settings.load()
  return settings
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glaia-settings-'))
})
afterEach(() => fs.rm(dir, { recursive: true, force: true }))

describe('two copies of Glaia open together', () => {
  it('a permission taken away from assistants in one does not come back from the other', async () => {
    const first = await open()
    await first.update({ assistantAccess: 'write' })
    const second = await open()
    await first.update({ assistantAccess: 'off' })
    expect(await second.update({ selectedProviderId: 'gemini' })).toMatchObject({ assistantAccess: 'off', selectedProviderId: 'gemini' })
    expect(await readAssistantAccess(dir)).toBeNull()
  })

  it('each learns what the other lets assistants do', async () => {
    const [first, second] = [await open(), await open()]
    expect(await second.refreshAccess()).toBe(false)
    await first.update({ assistantAccess: 'read' })
    expect(await second.refreshAccess()).toBe(true)
    expect(second.get().assistantAccess).toBe('read')
  })

  it('the last choice of the person wins over changes still being saved', async () => {
    const settings = await open()
    await settings.update({ assistantAccess: 'write' })
    const saved = await Promise.all([settings.update({ theme: 'dark' }), settings.update({ assistantAccess: 'off' }), settings.update({ zoomFactor: 1.25 })])
    expect(saved.at(-1)).toMatchObject({ theme: 'dark', assistantAccess: 'off', zoomFactor: 1.25 })
    expect(await readAssistantAccess(dir)).toBeNull()
    expect(await fs.readdir(dir)).toEqual(['settings.json'])
  })
})
