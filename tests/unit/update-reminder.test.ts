import { describe, expect, it } from 'vitest'
import {
  addMonths,
  decideUpdateReminder,
  defaultUpdateState,
  normalizeUpdateState,
  updateChannel,
} from '../../src/main/updateReminder'

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h)

describe('addMonths', () => {
  it('moves by calendar months and clamps to the end of short months', () => {
    expect(addMonths(at(2026, 12, 7), 6)).toEqual(at(2027, 6, 7))
    expect(addMonths(at(2026, 8, 31), 6)).toEqual(at(2027, 2, 28))
    expect(addMonths(at(2027, 8, 31), 6)).toEqual(at(2028, 2, 29))
  })
})

describe('decideUpdateReminder', () => {
  const built = at(2026, 12, 7)

  it('stays quiet while the build is younger than six months', () => {
    expect(decideUpdateReminder(built, null, at(2027, 6, 6))).toEqual({ show: false, record: null })
  })

  it('shows once the build is six months old and records when', () => {
    const now = at(2027, 6, 7)
    expect(decideUpdateReminder(built, null, now)).toEqual({ show: true, record: now.toISOString() })
  })

  it('then waits six months before showing again', () => {
    const shown = at(2027, 6, 7).toISOString()
    expect(decideUpdateReminder(built, shown, at(2027, 12, 6)).show).toBe(false)
    expect(decideUpdateReminder(built, shown, at(2027, 12, 7)).show).toBe(true)
  })

  it('an updated build silences it: the new build is recent', () => {
    const shown = at(2027, 6, 7).toISOString()
    expect(decideUpdateReminder(at(2027, 7, 1), shown, at(2027, 12, 31)).show).toBe(false)
  })

  it('clock moved backwards: quiet, record untouched', () => {
    expect(decideUpdateReminder(built, at(2028, 1, 1).toISOString(), at(2027, 8, 1))).toEqual({ show: false, record: null })
  })

  it('an unreadable build date never shows', () => {
    expect(decideUpdateReminder(new Date('nope'), null, at(2030, 1, 1)).show).toBe(false)
  })
})

describe('state file', () => {
  it('a damaged file counts as missing', () => {
    expect(normalizeUpdateState({ schemaVersion: '1.0', lastShownAt: 'ieri' })).toEqual(defaultUpdateState())
    expect(normalizeUpdateState(null)).toEqual(defaultUpdateState())
  })
})

describe('updateChannel', () => {
  it('tells how this copy was installed', () => {
    expect(updateChannel('linux', { APPIMAGE: '/home/u/Glaia.AppImage' }, true)).toBe('appimage')
    expect(updateChannel('linux', {}, true)).toBe('linux-package')
    expect(updateChannel('win32', {}, true)).toBe('windows')
    expect(updateChannel('darwin', {}, true)).toBe('macos')
    expect(updateChannel('linux', {}, false)).toBe('other')
  })
})
