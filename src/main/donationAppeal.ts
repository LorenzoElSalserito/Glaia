/**
 * Rules of the monthly "support Glaia" appeal (docs/studi/DONAZIONI.md).
 *
 * No Electron imports: decision, counters and URLs are covered by vitest.
 * The main process persists the state these functions compute (`JsonStateStore`).
 */
import {
  DONATION_AMOUNTS,
  DonationAppealStateSchema,
  type DonationAppealInfo,
  type DonationAppealState,
} from '../shared/contracts/donation'

/** The project's PayPal.Me page. */
export const DONATION_URL = 'https://www.paypal.com/paypalme/lorenzodemarco92'
export const DONATION_CURRENCY = 'EUR'

/**
 * Next roadmap feature, shown in the appeal as "coming next".
 * An i18n key (`appeal.upcoming.<key>`): update it at every release with a real
 * item from `docs/PLAN.md`.
 */
export const UPCOMING_FEATURE = 'secondAccount'

/** Calendar month in local time, `YYYY-MM`. */
export function monthKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

/** Month before `date`: January gives December of the previous year. */
export function previousMonthKey(date: Date): string {
  return monthKey(new Date(date.getFullYear(), date.getMonth() - 1, 1))
}

export function defaultAppealState(): DonationAppealState {
  return DonationAppealStateSchema.parse({ schemaVersion: '1.0' })
}

/** Validates what comes from disk; a damaged file counts as missing. */
export function normalizeAppealState(raw: unknown): DonationAppealState {
  const result = DonationAppealStateSchema.safeParse(raw)
  return result.success ? result.data : defaultAppealState()
}

interface AppealDecision {
  show: boolean
  /** Month to record, or null when the record stays as it is. */
  record: string | null
}

/**
 * Decides whether the appeal shows at startup.
 *
 * - First launch ever (no month recorded): no appeal, record the current month.
 *   Installing on 31 December shows the appeal on the first launch in January.
 * - A month later than the recorded one: show and record.
 * - Same month, or clock moved backwards: no appeal, record unchanged.
 *
 * `YYYY-MM` keys have a fixed length, so string comparison is enough.
 */
export function decideAppeal(lastMonth: string | null, now: Date): AppealDecision {
  const current = monthKey(now)
  if (lastMonth === null) return { show: false, record: current }
  if (current > lastMonth) return { show: true, record: current }
  return { show: false, record: null }
}

/** Counts one provider opening. Keeps the current and the previous month. */
export function countProviderOpen(
  state: DonationAppealState,
  now: Date
): DonationAppealState {
  const current = monthKey(now)
  const next = { ...state }
  if (next.openedMonth !== current) {
    if (next.openedMonth !== null && next.openedMonth < current) {
      next.previousMonth = next.openedMonth
      next.openedPreviousMonth = next.openedThisMonth
    }
    next.openedMonth = current
    next.openedThisMonth = 0
  }
  next.openedThisMonth += 1
  next.openedTotal += 1
  return next
}

/** Providers opened in the month before `now`; 0 when that month was not recorded. */
export function openedInPreviousMonth(state: DonationAppealState, now: Date): number {
  const previous = previousMonthKey(now)
  if (state.openedMonth === previous) return state.openedThisMonth
  if (state.previousMonth === previous) return state.openedPreviousMonth
  return 0
}

/**
 * Reply of `app:donation-appeal`. The month is recorded as the appeal is about
 * to show, so a crash does not bring it back in the same month.
 */
export function answerAppeal(
  state: DonationAppealState,
  now: Date,
  providers: number
): { info: DonationAppealInfo; next: DonationAppealState | null } {
  const { show, record } = decideAppeal(state.lastMonth, now)
  const info: DonationAppealInfo = {
    show,
    openedLastMonth: openedInPreviousMonth(state, now),
    openedTotal: state.openedTotal,
    providers,
    upcoming: UPCOMING_FEATURE,
  }
  return { info, next: record ? { ...state, lastMonth: record } : null }
}

/**
 * Donation URL. PayPal.Me takes the amount as the last path segment
 * (`…/lorenzodemarco92/10EUR`). The renderer only passes a number: an amount
 * outside the list returns null and opens nothing.
 */
export function donationUrl(amount?: unknown): string | null {
  if (amount === undefined || amount === null) return DONATION_URL
  if (!(DONATION_AMOUNTS as readonly unknown[]).includes(amount)) return null
  return `${DONATION_URL}/${String(amount)}${DONATION_CURRENCY}`
}

/**
 * Appeal clock. `GLAIA_E2E_NOW` (ISO date) replaces it only under the test
 * launcher (`tests/e2e/launch.cjs` sets `GLAIA_TEST_DIR`).
 */
export function appealNow(env: NodeJS.ProcessEnv = process.env): Date {
  const override = env['GLAIA_E2E_NOW']
  if (override && env['GLAIA_TEST_DIR']) {
    const parsed = new Date(override)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return new Date()
}
