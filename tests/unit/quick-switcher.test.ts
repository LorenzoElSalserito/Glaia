import { describe, expect, it } from 'vitest'
import type { ProviderManifest } from '../../src/shared/contracts'
import { filterProviders, normalizeQuery } from '../../src/renderer/src/providerFilter'
import { isQuickSwitcherInput, type KeyInput } from '../../src/main/shortcuts'

const p = (id: string, name: string) => ({ id, name }) as ProviderManifest
const catalog = [
  p('chatgpt', 'ChatGPT'),
  p('claude', 'Claude'),
  p('mistral', 'Mistral Le Chat'),
  p('perplexity', 'Perplexity'),
  p('deepseek', 'DeepSeek Chat'),
  p('qwen', 'Qwen Chat'),
]
const ids = (list: ProviderManifest[]) => list.map((x) => x.id)

describe('normalizeQuery', () => {
  it('ignores case, accents and outer spaces', () => {
    expect(normalizeQuery('  Èlite Ças ')).toBe('elite cas')
  })
})

describe('filterProviders', () => {
  it('an empty query keeps the whole catalog in order', () => {
    expect(ids(filterProviders(catalog, '  '))).toEqual(ids(catalog))
  })

  it('ranks name prefix, then word prefix, then substring', () => {
    expect(ids(filterProviders(catalog, 'chat'))).toEqual(['chatgpt', 'mistral', 'deepseek', 'qwen'])
    expect(ids(filterProviders(catalog, 'pl'))).toEqual(['perplexity'])
  })

  it('matches case and accents loosely', () => {
    expect(ids(filterProviders(catalog, 'CLÀUDE'))).toEqual(['claude'])
  })

  it('falls back to the id', () => {
    expect(ids(filterProviders([p('gemini-work', 'Lavoro')], 'gemini'))).toEqual(['gemini-work'])
  })

  it('returns nothing when nothing matches', () => {
    expect(filterProviders(catalog, 'zzz')).toEqual([])
  })
})

describe('isQuickSwitcherInput', () => {
  const k = (over: Partial<KeyInput>) =>
    isQuickSwitcherInput({ type: 'keyDown', key: 'k', code: 'KeyK', control: false, meta: false, alt: false, shift: false, ...over })
  it('Ctrl+K and Cmd+K on key down only', () => {
    expect(k({ control: true })).toBe(true)
    expect(k({ meta: true, key: 'K' })).toBe(true)
    expect(k({})).toBe(false)
    expect(k({ control: true, type: 'keyUp' })).toBe(false)
    expect(k({ control: true, shift: true })).toBe(false)
    expect(k({ control: true, alt: true })).toBe(false)
    expect(k({ control: true, key: 'j' })).toBe(false)
  })
})
