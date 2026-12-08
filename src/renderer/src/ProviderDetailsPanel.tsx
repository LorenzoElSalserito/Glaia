import React, { useEffect, useId, useRef } from 'react'
import type { ProviderManifest } from '../../shared/contracts'
import { useT } from './i18n'
import { useModalDialog } from './useModalDialog'

interface ProviderDetailsPanelProps {
  provider: ProviderManifest
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onResetSession: () => void
  /** 1-based position in the catalog order. */
  position: number
  total: number
  /** Moves the provider by `delta` places (-1 up, 1 down). */
  onMove: (delta: number) => void
}

export function ProviderDetailsPanel({
  provider,
  onClose,
  onEdit,
  onDelete,
  onResetSession,
  position,
  total,
  onMove,
}: ProviderDetailsPanelProps): JSX.Element {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const upRef = useRef<HTMLButtonElement>(null)
  const downRef = useRef<HTMLButtonElement>(null)
  /** Set when a move reaches an end and disables the button that had the focus. */
  const handOff = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    handOff.current?.focus()
    handOff.current = null
  }, [position])

  const move = (delta: number) => {
    const next = position + delta
    if (next <= 1) handOff.current = downRef.current
    else if (next >= total) handOff.current = upRef.current
    onMove(delta)
  }
  const trapFocus = useModalDialog(dialogRef)
  const t = useT()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const permissions =
    [
      provider.allowPopups && t('details.permPopup'),
      provider.allowNotifications && t('details.permNotifications'),
      provider.allowClipboardRead && t('details.permClipboardRead'),
      provider.allowClipboardWrite && t('details.permClipboardWrite'),
    ]
      .filter(Boolean)
      .join(', ') || t('details.permNone')

  return (
    <div className="modal-backdrop">
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapFocus}
      >
        <h2 id={titleId}>{provider.name}</h2>
        <dl className="details-list">
          <dt>{t('details.identifier')}</dt>
          <dd>
            <code>{provider.id}</code>
          </dd>
          <dt>{t('details.startUrl')}</dt>
          <dd>{provider.startUrl}</dd>
          <dt>{t('details.partition')}</dt>
          <dd>
            <code>{provider.partition}</code>
          </dd>
          <dt>{t('details.permissions')}</dt>
          <dd>{permissions}</dd>
          <dt>{t('details.position')}</dt>
          <dd className="details-list__position">
            <span>{t('details.positionValue', { position, total })}</span>
            <span className="details-list__move">
              <button
                ref={upRef}
                type="button"
                className="btn btn--small"
                onClick={() => move(-1)}
                disabled={position <= 1}
              >
                {t('details.moveUp')}
              </button>
              <button
                ref={downRef}
                type="button"
                className="btn btn--small"
                onClick={() => move(1)}
                disabled={position >= total}
              >
                {t('details.moveDown')}
              </button>
            </span>
          </dd>
          <dt>{t('details.state')}</dt>
          <dd>
            {provider.enabled ? t('details.enabled') : t('details.disabled')}
          </dd>
        </dl>

        <p className="field__hint">{t('details.resetHint')}</p>

        <div className="modal__actions">
          <button type="button" className="btn" onClick={onResetSession}>
            {t('details.resetLocal')}
          </button>
          <button type="button" className="btn btn--danger" onClick={onDelete}>
            {t('details.remove')}
          </button>
          <button type="button" className="btn" onClick={onEdit}>
            {t('details.edit')}
          </button>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            {t('details.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
