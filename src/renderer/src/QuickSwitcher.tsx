import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ProviderManifest } from '../../shared/contracts'
import { useT } from './i18n'
import { useBackdropClose, useModalDialog } from './useModalDialog'
import { filterProviders } from './providerFilter'
import { shortcutLabel } from './shortcuts'

interface QuickSwitcherProps {
  providers: ProviderManifest[]
  activeProviderId: string | null
  showLabels: boolean
  onSelect: (provider: ProviderManifest) => void
  onClose: () => void
}

/**
 * Ctrl+K provider switcher: a combobox over the catalog. Type to filter,
 * arrows to move, Enter to open, Escape to close.
 */
export function QuickSwitcher({
  providers,
  activeProviderId,
  showLabels,
  onSelect,
  onClose,
}: QuickSwitcherProps): JSX.Element {
  const t = useT()
  const titleId = useId()
  const listId = useId()
  const optionPrefix = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const trapFocus = useModalDialog(dialogRef, inputRef)
  const backdrop = useBackdropClose(onClose)

  const results = useMemo(() => filterProviders(providers, query), [providers, query])
  const current = results[Math.min(index, results.length - 1)]

  // Keep the highlighted option in view while moving with the arrows.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [index, results])

  const optionId = (provider: ProviderManifest) => `${optionPrefix}-${provider.id}`
  // Ctrl+1…9 follow the catalog order, not the filtered one.
  const shortcut = (provider: ProviderManifest) => shortcutLabel(providers.indexOf(provider))

  // Scrolling the list under a still pointer fires mousemove too: only a real
  // pointer move may take the highlight away from the keyboard.
  const onOptionMouseMove = (event: React.MouseEvent, i: number) => {
    const last = pointer.current
    pointer.current = { x: event.screenX, y: event.screenY }
    if (last && (last.x !== event.screenX || last.y !== event.screenY)) setIndex(i)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const last = results.length - 1
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      case 'ArrowDown':
        event.preventDefault()
        setIndex((i) => (i >= last ? 0 : i + 1))
        return
      case 'ArrowUp':
        event.preventDefault()
        setIndex((i) => (i <= 0 ? last : i - 1))
        return
      case 'Home':
      case 'End':
        if (event.ctrlKey) {
          event.preventDefault()
          setIndex(event.key === 'Home' ? 0 : last)
        }
        return
      case 'Enter':
        event.preventDefault()
        if (current) onSelect(current)
        return
      default:
        trapFocus(event)
    }
  }

  return (
    <div className="modal-backdrop switcher-backdrop" {...backdrop}>
      <div
        ref={dialogRef}
        className="modal switcher"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="sr-only">
          {t('switcher.title')}
        </h2>
        <div className="switcher__field">
          <svg
            className="switcher__icon"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM16 16l5 5" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={t('switcher.inputLabel')}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current ? optionId(current) : undefined}
            placeholder={t('switcher.placeholder')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setIndex(0)
            }}
            spellCheck={false}
            autoComplete="off"
          />
          <kbd className="switcher__esc" aria-hidden="true">
            Esc
          </kbd>
        </div>

        {providers.length === 0 ? (
          <p id={listId} className="switcher__empty">
            {t('switcher.noProviders')}
          </p>
        ) : results.length > 0 ? (
          <ul ref={listRef} id={listId} role="listbox" aria-label={t('switcher.listLabel')} className="switcher__list">
            {results.map((provider, i) => {
              const selected = provider === current
              const active = provider.id === activeProviderId
              const keys = shortcut(provider)
              return (
                <li
                  key={provider.id}
                  id={optionId(provider)}
                  role="option"
                  aria-selected={selected}
                  className={selected ? 'switcher__option switcher__option--selected' : 'switcher__option'}
                  onMouseMove={(event) => onOptionMouseMove(event, i)}
                  onClick={() => onSelect(provider)}
                >
                  <span className="switcher__initial" aria-hidden="true">
                    {provider.name.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                  <span className="switcher__name">{showLabels ? provider.name : provider.id}</span>
                  {active && <span className="switcher__badge">{t('switcher.active')}</span>}
                  {keys && (
                    <kbd className="switcher__shortcut" aria-hidden="true">
                      {keys}
                    </kbd>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p id={listId} className="switcher__empty">
            {t('switcher.empty', { query: query.trim() })}
          </p>
        )}

        <p className="switcher__hint" aria-hidden="true">
          <span><kbd>↑</kbd> <kbd>↓</kbd> {t('switcher.hintMove')}</span>
          <span><kbd>{t('switcher.keyEnter')}</kbd> {t('switcher.hintOpen')}</span>
        </p>
        <p role="status" className="sr-only">
          {t(results.length === 1 ? 'switcher.count.one' : 'switcher.count.other', { count: results.length })}
        </p>
      </div>
    </div>
  )
}
