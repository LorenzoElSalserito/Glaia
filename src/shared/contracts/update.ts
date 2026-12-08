import { z } from 'zod'

/**
 * Internal state of the update reminder, stored in
 * `Documents/Glaia/update-reminder.json`. Only the main process writes it.
 */
export const UpdateReminderStateSchema = z.object({
  schemaVersion: z.literal('1.0'),
  /** When the reminder was last shown (ISO date), or null. */
  lastShownAt: z.string().datetime().nullable().default(null),
})

export type UpdateReminderState = z.infer<typeof UpdateReminderStateSchema>

/** How this copy of Glaia was installed, which decides how to update it. */
export type UpdateChannel = 'linux-package' | 'appimage' | 'windows' | 'macos' | 'other'

/** Reply of the `app:update-reminder` channel. */
export interface UpdateReminderInfo {
  show: boolean
  version: string
  /** ISO date of the running build. */
  builtAt: string
  channel: UpdateChannel
}
