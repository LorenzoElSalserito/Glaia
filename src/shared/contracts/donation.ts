import { z } from 'zod'

/** Amounts offered by the monthly appeal, in euro. */
export const DONATION_AMOUNTS = [5, 10, 25, 50] as const
export type DonationAmount = (typeof DONATION_AMOUNTS)[number]

/** Amount marked as "suggested": the author's choice, not data about donors. */
export const SUGGESTED_DONATION_AMOUNT: DonationAmount = 10

const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

/**
 * Internal appeal state, stored in `Documents/Glaia/donation-appeal.json`.
 * Only the main process reads and writes it: the renderer has no channel to change it.
 */
export const DonationAppealStateSchema = z.object({
  schemaVersion: z.literal('1.0'),
  /** Month of the last appeal shown (or of the first launch), `YYYY-MM`. */
  lastMonth: monthKey.nullable().default(null),
  /** Month that `openedThisMonth` refers to. */
  openedMonth: monthKey.nullable().default(null),
  openedThisMonth: z.number().int().nonnegative().default(0),
  /** Month that `openedPreviousMonth` refers to. */
  previousMonth: monthKey.nullable().default(null),
  openedPreviousMonth: z.number().int().nonnegative().default(0),
  openedTotal: z.number().int().nonnegative().default(0),
})

export type DonationAppealState = z.infer<typeof DonationAppealStateSchema>

/** Reply of the `app:donation-appeal` channel. */
export interface DonationAppealInfo {
  show: boolean
  /** Providers opened in the month that just ended. */
  openedLastMonth: number
  /** Providers opened since the appeal started counting. */
  openedTotal: number
  /** Providers in the local catalog. */
  providers: number
  /** i18n key of the next feature on the roadmap (`appeal.upcoming.<key>`). */
  upcoming: string
}
