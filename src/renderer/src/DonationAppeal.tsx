import React, { useEffect, useId, useRef, useState } from 'react'
import {
  DONATION_AMOUNTS,
  SUGGESTED_DONATION_AMOUNT,
  type DonationAmount,
  type DonationAppealInfo,
} from '../../shared/contracts'
import { useLocale, useT } from './i18n'
import { useBackdropClose, useModalDialog } from './useModalDialog'
import { ICONS, Icon } from './Icon'
import appIcon from '../assets/icon-192.png'

interface DonationAppealProps {
  info: DonationAppealInfo
  onClose: () => void
}

/**
 * Monthly appeal to support Glaia. `App` opens it when the main process
 * answers `show: true` on `app:donation-appeal` (docs/studi/DONAZIONI.md).
 */
export function DonationAppeal({ info, onClose }: DonationAppealProps): JSX.Element {
  const t = useT()
  const locale = useLocale()
  const titleId = useId()
  const bodyId = useId()
  const amountsId = useId()
  const thanksId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [thanked, setThanked] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const euros = new Intl.NumberFormat(locale === 'en' ? 'en-IE' : 'it-IT', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  })

  // Focus starts on the scrollable text, not on a button: a stray Enter does
  // not open PayPal, and arrow keys scroll the message (WCAG 2.1.1).
  const trapFocus = useModalDialog(dialogRef, scrollRef)
  const backdrop = useBackdropClose(onClose)

  useEffect(() => {
    if (thanked) dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [thanked])

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    trapFocus(event)
  }

  const donate = async (amount?: DonationAmount) => {
    setError(null)
    try {
      await window.glaia.app.donate(amount)
      setThanked(true)
    } catch {
      setError(t('appeal.donateFailed'))
    }
  }

  const usage =
    info.openedLastMonth > 0
      ? { key: 'appeal.usage.lastMonth', count: info.openedLastMonth }
      : info.openedTotal > 0
        ? { key: 'appeal.usage.total', count: info.openedTotal }
        : info.providers > 0
          ? { key: 'appeal.usage.catalog', count: info.providers }
          : null

  return (
    <div className="modal-backdrop appeal-backdrop" {...backdrop}>
      <div
        ref={dialogRef}
        className="modal appeal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={thanked ? undefined : bodyId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <button
          type="button"
          className="icon-button appeal__close"
          onClick={onClose}
          aria-label={t('appeal.closeAria')}
          title={t('appeal.closeAria')}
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
              <span className="appeal__heart">
                <Icon className="appeal__icon" path={ICONS.heart} />
              </span>
            </div>
            <h2 id={titleId}>{thanked ? t('appeal.thanksTitle') : t('appeal.title')}</h2>
          </header>

          {thanked ? (
            <div className="appeal__content" role="status">
              <p id={thanksId} className="appeal__lead">
                {t('appeal.thanksBody')}
              </p>
              <p className="appeal__signature">{t('appeal.signature')}</p>
            </div>
          ) : (
            <div className="appeal__content">
              <div id={bodyId}>
                <p className="appeal__lead">{t('appeal.body1')}</p>
                <p>{t('appeal.body2')}</p>
              </div>

              {usage && (
                <p className="appeal__usage">
                  <Icon className="appeal__icon" path={ICONS.heart} />
                  <span>
                    {t(`${usage.key}.${usage.count === 1 ? 'one' : 'other'}`, {
                      count: usage.count,
                    })}
                  </span>
                </p>
              )}

              <ul className="appeal__values" aria-label={t('appeal.valuesLabel')}>
                <li>
                  <Icon className="appeal__icon" path={ICONS.shield} />
                  {t('appeal.value.noAds')}
                </li>
                <li>
                  <Icon className="appeal__icon" path={ICONS.device} />
                  {t('appeal.value.local')}
                </li>
                <li>
                  <Icon className="appeal__icon" path={ICONS.refresh} />
                  {t('appeal.value.free')}
                </li>
              </ul>

              <div role="group" aria-labelledby={amountsId}>
                <p id={amountsId} className="appeal__label">
                  {t('appeal.amountsLabel')}
                </p>
                <div className="appeal__amounts">
                  {DONATION_AMOUNTS.map((amount) => {
                    const impact = t(`appeal.amount.${amount}`)
                    const suggested = amount === SUGGESTED_DONATION_AMOUNT
                    return (
                      <button
                        key={amount}
                        type="button"
                        className={
                          suggested ? 'appeal__amount appeal__amount--suggested' : 'appeal__amount'
                        }
                        onClick={() => void donate(amount)}
                        aria-label={t(suggested ? 'appeal.amountAriaSuggested' : 'appeal.amountAria', {
                          amount: euros.format(amount),
                          impact,
                        })}
                      >
                        {suggested && (
                          <span className="appeal__badge" aria-hidden="true">
                            {t('appeal.suggested')}
                          </span>
                        )}
                        <span className="appeal__sum">{euros.format(amount)}</span>
                        <span className="appeal__impact">{impact}</span>
                      </button>
                    )
                  })}
                </div>
                <button type="button" className="btn appeal__other" onClick={() => void donate()}>
                  {t('appeal.otherAmount')}
                  <Icon className="appeal__icon" path={ICONS.external} />
                </button>
                <p className="appeal__note">{t('appeal.paypalNote')}</p>
              </div>

              {error && (
                <p className="field__error" role="alert">
                  {error}
                </p>
              )}

              <p className="appeal__upcoming">
                <Icon className="appeal__icon" path={ICONS.spark} />
                <span>
                  <strong>{t('appeal.upcomingLabel')}:</strong>{' '}
                  {t(`appeal.upcoming.${info.upcoming}`)}
                </span>
              </p>

              <p className="appeal__signature">{t('appeal.signature')}</p>
              <p className="appeal__footnote appeal__footnote--inline">{t('appeal.footnote')}</p>
            </div>
          )}
        </div>

        <footer className="appeal__footer">
          {!thanked && <p className="appeal__footnote">{t('appeal.footnote')}</p>}
          <button
            type="button"
            className={thanked ? 'btn btn--primary' : 'btn'}
            onClick={onClose}
            data-autofocus={thanked ? '' : undefined}
            aria-describedby={thanked ? thanksId : undefined}
          >
            {thanked ? t('appeal.thanksClose') : t('appeal.notNow')}
          </button>
        </footer>
      </div>
    </div>
  )
}
