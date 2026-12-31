import { promises as fs } from 'fs'
import { join } from 'path'
import { AppSettingsSchema, type AppSettings } from '../shared/contracts/settings'

export type AssistantAccess = Exclude<AppSettings['assistantAccess'], 'off'>

/**
 * What Glaia lets an assistant do, read from the app's settings at every
 * request: a choice made in Settings counts at once. Anything unreadable
 * means "nothing".
 */
export async function readAssistantAccess(dataDir: string): Promise<AssistantAccess | null> {
  try {
    const { assistantAccess } = AppSettingsSchema.parse(JSON.parse(await fs.readFile(join(dataDir, 'settings.json'), 'utf8')))
    return assistantAccess === 'off' ? null : assistantAccess
  } catch {
    return null
  }
}
