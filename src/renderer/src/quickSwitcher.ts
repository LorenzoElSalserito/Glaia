import type { ProviderManifest } from '../../shared/contracts'

/** Lowercase, without accents: "Mistral Le Chat" and "mistral le chat" match. */
export function normalizeQuery(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/**
 * Providers matching `query`, best first:
 * 0 name starts with it, 1 a word of the name starts with it,
 * 2 name contains it, 3 id contains it. Same rank keeps catalog order.
 * An empty query returns the whole catalog.
 */
export function filterProviders(providers: ProviderManifest[], query: string): ProviderManifest[] {
  const q = normalizeQuery(query)
  if (!q) return [...providers]
  const ranked: { provider: ProviderManifest; rank: number; index: number }[] = []
  providers.forEach((provider, index) => {
    const name = normalizeQuery(provider.name)
    let rank = -1
    if (name.startsWith(q)) rank = 0
    else if (name.split(/[\s\-_.]+/).some((word) => word.startsWith(q))) rank = 1
    else if (name.includes(q)) rank = 2
    else if (provider.id.includes(q)) rank = 3
    if (rank >= 0) ranked.push({ provider, rank, index })
  })
  return ranked.sort((a, b) => a.rank - b.rank || a.index - b.index).map((r) => r.provider)
}

