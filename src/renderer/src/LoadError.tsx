import React from 'react'
import type { ProviderViewState } from '../../shared/contracts'
import { useT } from './i18n'

/** Chromium's code for a computer without a network. */
const OFFLINE = '-106'
/** Its codes for a certificate that cannot be trusted. */
const CERTIFICATE = /^-2\d\d$/

/** Takes the place of a page that did not load: why, and what to do next. */
export function LoadError({ name, state }: { name: string; state: ProviderViewState }): JSX.Element {
  const t = useT()
  const code = state.lastErrorCode ?? ''
  const cause = code === OFFLINE ? 'offline' : CERTIFICATE.test(code) ? 'certificate' : 'other'
  return (
    <div className="webview-host__placeholder">
      <div className="empty-state" role="alert">
        <h2>{t('loadError.title', { name })}</h2>
        <p>{t(`loadError.${cause}`)}</p>
        <div className="empty-state__cta">
          <button type="button" className="btn btn--primary" onClick={() => window.glaia.providerView.reload()}>
            {t('loadError.retry')}
          </button>
          <button type="button" className="btn" onClick={() => window.glaia.providerView.openExternal()}>
            {t('toolbar.openExternal')}
          </button>
        </div>
        <p className="empty-state__detail">{[state.lastErrorMessage, code].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
  )
}
