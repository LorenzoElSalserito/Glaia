/**
 * Rules of the six-monthly "please update" reminder (docs/studi/AGGIORNAMENTI.md).
 *
 * Glaia never checks for updates over the network. It only knows when the
 * running build was made: a build older than six months may be outdated, so
 * the reminder shows, at most once every six months. Updating installs a newer
 * build and the reminder goes quiet by itself.
 *
 * No Electron imports: covered by vitest.
 */
import {
  UpdateReminderStateSchema,
  type UpdateChannel,
  type UpdateReminderState,
} from '../shared/contracts/update'

export const UPDATE_INTERVAL_MONTHS = 6

/** Public release page; opened only when the user asks for it. */
export const RELEASES_URL = 'https://github.com/LorenzoElSalserito/Glaia/releases'

/**
 * `date` plus `months` calendar months, clamped to the last day of the target
 * month (31 August + 6 months = 28 or 29 February).
 */
export function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getTime())
  const day = target.getDate()
  target.setDate(1)
  target.setMonth(target.getMonth() + months)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, lastDay))
  return target
}

export function defaultUpdateState(): UpdateReminderState {
  return UpdateReminderStateSchema.parse({ schemaVersion: '1.0' })
}

/** Validates what comes from disk; a damaged file counts as missing. */
export function normalizeUpdateState(raw: unknown): UpdateReminderState {
  const result = UpdateReminderStateSchema.safeParse(raw)
  return result.success ? result.data : defaultUpdateState()
}

/**
 * Shows when the build is at least six months old and the reminder has not
 * shown in the last six months. A last-shown date in the future (clock moved
 * backwards) keeps it quiet without touching the record.
 */
export function decideUpdateReminder(
  builtAt: Date,
  lastShownAt: string | null,
  now: Date
): { show: boolean; record: string | null } {
  if (Number.isNaN(builtAt.getTime())) return { show: false, record: null }
  if (now < addMonths(builtAt, UPDATE_INTERVAL_MONTHS)) return { show: false, record: null }
  if (lastShownAt) {
    const last = new Date(lastShownAt)
    if (last > now || now < addMonths(last, UPDATE_INTERVAL_MONTHS)) {
      return { show: false, record: null }
    }
  }
  return { show: true, record: now.toISOString() }
}

/** How this copy was installed, from the platform and the AppImage runtime. */
export function updateChannel(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  isPackaged: boolean
): UpdateChannel {
  if (!isPackaged) return 'other'
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'macos'
  if (platform === 'linux') return env['APPIMAGE'] ? 'appimage' : 'linux-package'
  return 'other'
}
