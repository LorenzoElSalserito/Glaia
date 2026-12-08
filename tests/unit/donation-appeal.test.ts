import { describe, expect, it } from 'vitest'
import {
  DONATION_URL,
  answerAppeal,
  appealNow,
  countProviderOpen,
  decideAppeal,
  defaultAppealState,
  donationUrl,
  monthKey,
  normalizeAppealState,
  openedInPreviousMonth,
  previousMonthKey,
} from '../../src/main/donationAppeal'

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h)

describe('monthKey', () => {
  it('uses local calendar month with leading zeros', () => {
    expect(monthKey(at(2026, 1, 1))).toBe('2026-01')
    expect(monthKey(at(2026, 12, 31, 23))).toBe('2026-12')
  })

  it('previous month of January is December of the year before', () => {
    expect(previousMonthKey(at(2027, 1, 1))).toBe('2026-12')
    expect(previousMonthKey(at(2026, 3, 31))).toBe('2026-02')
  })
})

describe('decideAppeal', () => {
  it('first launch ever records the month without showing', () => {
    expect(decideAppeal(null, at(2026, 12, 31))).toEqual({ show: false, record: '2026-12' })
  })

  it('installed on 31 December: the appeal shows on the first launch of 1 January', () => {
    const install = decideAppeal(null, at(2026, 12, 31, 22))
    expect(install.show).toBe(false)
    const newYear = decideAppeal(install.record, at(2027, 1, 1, 9))
    expect(newYear).toEqual({ show: true, record: '2027-01' })
  })

  it('shows once per month: same month launches stay quiet', () => {
    expect(decideAppeal('2026-12', at(2026, 12, 7))).toEqual({ show: false, record: null })
    expect(decideAppeal('2026-12', at(2026, 12, 31, 23))).toEqual({ show: false, record: null })
  })

  it('shows after a gap of several months', () => {
    expect(decideAppeal('2026-03', at(2026, 11, 2))).toEqual({ show: true, record: '2026-11' })
  })

  it('clock moved backwards: no appeal and the record stays', () => {
    expect(decideAppeal('2027-02', at(2027, 1, 15))).toEqual({ show: false, record: null })
  })
})

describe('answerAppeal', () => {
  it('records the month when it shows, so a crash does not repeat it', () => {
    const state = { ...defaultAppealState(), lastMonth: '2026-11' }
    const { info, next } = answerAppeal(state, at(2026, 12, 1), 3)
    expect(info).toMatchObject({ show: true, providers: 3, upcoming: 'secondAccount' })
    expect(next?.lastMonth).toBe('2026-12')
    const again = answerAppeal(next!, at(2026, 12, 1, 18), 3)
    expect(again.info.show).toBe(false)
    expect(again.next).toBeNull()
  })
})

describe('provider counters', () => {
  it('rolls the month and reports the one that just ended', () => {
    let state = defaultAppealState()
    for (let i = 0; i < 4; i++) state = countProviderOpen(state, at(2026, 12, 10))
    state = countProviderOpen(state, at(2027, 1, 1))
    expect(state.openedThisMonth).toBe(1)
    expect(state.openedPreviousMonth).toBe(4)
    expect(state.openedTotal).toBe(5)
    expect(openedInPreviousMonth(state, at(2027, 1, 1))).toBe(4)
  })

  it('counts the current month as previous before any open in the new month', () => {
    let state = defaultAppealState()
    state = countProviderOpen(state, at(2026, 12, 3))
    state = countProviderOpen(state, at(2026, 12, 4))
    expect(openedInPreviousMonth(state, at(2027, 1, 1))).toBe(2)
  })

  it('does not invent numbers for months it never saw', () => {
    const state = countProviderOpen(defaultAppealState(), at(2026, 9, 1))
    expect(openedInPreviousMonth(state, at(2026, 12, 1))).toBe(0)
  })
})

describe('state file', () => {
  it('a damaged or hand-edited file counts as missing', () => {
    expect(normalizeAppealState({ schemaVersion: '1.0', lastMonth: '2026-13' })).toEqual(defaultAppealState())
    expect(normalizeAppealState('garbage')).toEqual(defaultAppealState())
    expect(normalizeAppealState({ schemaVersion: '1.0', lastMonth: '2026-05' }).lastMonth).toBe('2026-05')
  })
})

describe('donationUrl', () => {
  it('builds PayPal.Me links only for the allowed amounts', () => {
    expect(donationUrl()).toBe(DONATION_URL)
    expect(donationUrl(10)).toBe(`${DONATION_URL}/10EUR`)
    expect(donationUrl(7)).toBeNull()
    expect(donationUrl('10')).toBeNull()
    expect(donationUrl('https://evil.test')).toBeNull()
  })
})

describe('appealNow', () => {
  it('honours GLAIA_E2E_NOW only under the test launcher', () => {
    const iso = '2027-01-01T09:00:00'
    expect(appealNow({ GLAIA_E2E_NOW: iso, GLAIA_TEST_DIR: '/tmp/x' }).getTime()).toBe(new Date(iso).getTime())
    expect(Math.abs(appealNow({ GLAIA_E2E_NOW: iso }).getTime() - Date.now())).toBeLessThan(5000)
  })
})
