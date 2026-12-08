import React, { useId, useRef, useState } from 'react'
import type { UpdateReminderInfo } from '../../shared/contracts'
import { useLocale, useT } from './i18n'
import { useBackdropClose, useModalDialog } from './useModalDialog'
import { ICONS, Icon } from './Icon'
import appIcon from '../assets/icon-192.png'

interface UpdateReminderProps {
  info: UpdateReminderInfo
  onClose: () => void
  /** Called after the release page opened in the browser. */
  onOpened: () => void
}

/**
 * Six-monthly reminder to update an old build. Glaia does not know whether a
 * newer release exists: it only knows the running build is over six months old
 * (docs/studi/AGGIORNAMENTI.md).
 */
export function UpdateReminder({ info, onClose, onOpened }: UpdateReminderProps): JSX.Element {
  const t = useT()
  const locale = useLocale()
  const titleId = useId()
  const bodyId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const trapFocus = useModalDialog(dialogRef, scrollRef)
  const backdrop = useBackdropClose(onClose)

  const builtOn = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'it-IT', {
    dateStyle: 'long',
  }).format(new Date(info.builtAt))

  const openReleases = async () => {
    setError(null)
    try {
      await window.glaia.app.openReleases()
      onOpened()
    } catch {
      setError(t('update.openFailed'))
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    trapFocus(event)
  }

  return (
    <div className="modal-backdrop appeal-backdrop" {...backdrop}>
      <div
        ref={dialogRef}
        className="modal appeal update"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <button
          type="button"
          className="icon-button appeal__close"
          onClick={onClose}
          aria-label={t('update.closeAria')}
          title={t('update.closeAria')}
        >
          <Icon className="appeal__icon" path={ICONS.close} />
        </button>

        <div
          ref={scrollRef}
          className="appeal__scroll"
          role="region"
          aria-labelledby={titleId}
          tabIndex={0}
        >
          <header className="appeal__hero">
            <div className="appeal__mark" aria-hidden="true">
              <img src={appIcon} alt="" width="64" height="64" />
              <span className="appeal__heart update__badge">
                <Icon className="appeal__icon" path={ICONS.arrowUp} />
              </span>
            </div>
            <h2 id={titleId}>{t('update.title')}</h2>
          </header>

          <div className="appeal__content">
            <div id={bodyId}>
              <p className="appeal__lead">
                {t('update.body', { version: info.version, date: builtOn })}
              </p>
              <p>{t('update.privacy')}</p>
            </div>

            <h3 className="appeal__label update__how">
              <Icon className="appeal__icon" path={ICONS.steps} />
              {t('update.how')}
            </h3>
            <p className="appeal__usage update__steps">{t(`update.channel.${info.channel}`)}</p>

            <p className="update__safe">
              <Icon className="appeal__icon" path={ICONS.shield} />
              <span>{t('update.dataSafe')}</span>
            </p>

            {error && (
              <p className="field__error" role="alert">
                {error}
              </p>
            )}
            <p className="appeal__footnote appeal__footnote--inline">{t('update.footnote')}</p>
          </div>
        </div>

        <footer className="appeal__footer">
          <p className="appeal__footnote">{t('update.footnote')}</p>
          <div className="update__actions">
            <button type="button" className="btn" onClick={onClose}>
              {t('update.later')}
            </button>
            <button type="button" className="btn btn--primary" onClick={() => void openReleases()}>
              {t('update.openReleases')}
              <Icon className="appeal__icon" path={ICONS.external} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
