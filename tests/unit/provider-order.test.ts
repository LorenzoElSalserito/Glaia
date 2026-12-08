import { describe, expect, it } from 'vitest'
import { applyOrder, moveItem } from '../../src/shared/providerOrder'
import { providerShortcutIndex, type KeyInput } from '../../src/main/shortcuts'

const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
const ids = (list: { id: string }[]) => list.map((x) => x.id).join('')

describe('moveItem', () => {
  it('moves up, down, to the ends, and clamps', () => {
    expect(ids(moveItem(items, 2, 1))).toBe('acbd')
    expect(ids(moveItem(items, 0, 3))).toBe('bcda')
    expect(ids(moveItem(items, 3, -5))).toBe('dabc')
    expect(ids(moveItem(items, 9, 0))).toBe('abcd')
  })

  it('never changes the input', () => {
    moveItem(items, 0, 3)
    expect(ids(items)).toBe('abcd')
  })
})

describe('applyOrder', () => {
  it('sorts by the given ids', () => {
    expect(ids(applyOrder(items, ['d', 'a', 'c', 'b']))).toBe('dacb')
  })

  it('refuses a list that drops, repeats or invents a provider', () => {
    expect(() => applyOrder(items, ['a', 'b', 'c'])).toThrow()
    expect(() => applyOrder(items, ['a', 'a', 'b', 'c'])).toThrow()
    expect(() => applyOrder(items, ['a', 'b', 'c', 'x'])).toThrow()
  })
})

describe('providerShortcutIndex', () => {
  const key = (over: Partial<KeyInput>) =>
    providerShortcutIndex({ type: 'keyDown', key: '1', code: 'Digit1', control: true, meta: false, alt: false, shift: false, ...over })

  it('Ctrl or Cmd with 1…9, row or numpad', () => {
    expect(key({})).toBe(0)
    expect(key({ code: 'Digit9', key: '9' })).toBe(8)
    expect(key({ code: 'Numpad3', key: '3' })).toBe(2)
    expect(key({ control: false, meta: true })).toBe(0)
  })

  it('reads the physical key: AZERTY "&" is still position 1', () => {
    expect(key({ key: '&' })).toBe(0)
  })

  it('ignores 0, other modifiers, key up and plain digits', () => {
    expect(key({ code: 'Digit0', key: '0' })).toBeNull()
    expect(key({ shift: true })).toBeNull()
    expect(key({ alt: true })).toBeNull()
    expect(key({ type: 'keyUp' })).toBeNull()
    expect(key({ control: false })).toBeNull()
  })
})
