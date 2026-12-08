/**
 * The catalog order is the order of the providers array in
 * providers.catalog.json: it is saved, exported and imported as it is, so
 * reordering needs no extra field and no migration.
 */

/** `list` with the item at `from` moved to `to`. `to` is clamped; an out-of-range `from` changes nothing. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  if (from < 0 || from >= next.length) return next
  const target = Math.max(0, Math.min(next.length - 1, to))
  const [item] = next.splice(from, 1)
  next.splice(target, 0, item as T)
  return next
}

/**
 * Items sorted as `ids` says. `ids` must name every item exactly once, so a
 * stale or tampered request can never drop or duplicate a provider.
 */
export function applyOrder<T extends { id: string }>(items: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  if (ids.length !== items.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
    throw new Error('The new order must list every provider exactly once')
  }
  return ids.map((id) => byId.get(id) as T)
}
