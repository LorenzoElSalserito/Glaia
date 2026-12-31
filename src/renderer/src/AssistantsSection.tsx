import React, { useEffect, useState } from 'react'
import type { AppSettings, AssistantLaunch } from '../../shared/contracts'
import { assistantConfig, type AssistantFormat } from './assistantConfigs'
import { useT } from './i18n'

type Access = AppSettings['assistantAccess']

interface AssistantsSectionProps {
  access: Access
  onChange: (access: Access) => void
}

const FORMATS: AssistantFormat[] = ['claude', 'codex', 'json']

/** What an AI assistant on this computer may do with the catalog, and how to connect one. */
export function AssistantsSection({ access, onChange }: AssistantsSectionProps): JSX.Element {
  const t = useT()
  return (
    <fieldset className="fieldset">
      <legend>{t('assistants.title')}</legend>
      <p className="field__hint">{t('assistants.intro')}</p>
      <div className="field">
        <label htmlFor="setting-assistants">{t('assistants.access')}</label>
        <select
          id="setting-assistants"
          aria-describedby="setting-assistants-hint"
          value={access}
          onChange={(e) => onChange(e.target.value as Access)}
        >
          <option value="off">{t('assistants.off')}</option>
          <option value="read">{t('assistants.read')}</option>
          <option value="write">{t('assistants.write')}</option>
        </select>
        <span id="setting-assistants-hint" className="field__hint">{t(`assistants.${access}Hint`)}</span>
      </div>
      {access !== 'off' && <AssistantSetup />}
    </fieldset>
  )
}

function AssistantSetup(): JSX.Element {
  const t = useT()
  const [format, setFormat] = useState<AssistantFormat>('claude')
  /** Undefined while it is prepared, null when it cannot be. */
  const [launch, setLaunch] = useState<AssistantLaunch | null | undefined>(undefined)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    window.glaia.assistants.launch().then(
      (value) => active && setLaunch(value),
      () => active && setLaunch(null)
    )
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  if (launch === undefined) return <p className="field__hint">{t('assistants.preparing')}</p>
  if (launch === null) return <p className="field__message" role="alert">{t('assistants.unavailable')}</p>

  const config = assistantConfig(format, launch)
  return (
    <>
      <div className="field">
        <label htmlFor="setting-assistant-app">{t('assistants.app')}</label>
        <select
          id="setting-assistant-app"
          aria-describedby="setting-assistant-app-hint"
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as AssistantFormat)
            setCopied(false)
          }}
        >
          {FORMATS.map((value) => <option key={value} value={value}>{t(`assistants.format.${value}`)}</option>)}
        </select>
        <span id="setting-assistant-app-hint" className="field__hint">{t(`assistants.formatHint.${format}`)}</span>
      </div>
      {/* Reachable with the keyboard: a long configuration scrolls. */}
      <pre className="config-code" tabIndex={0} role="region" aria-label={t('assistants.config')}>{config}</pre>
      <div className="config-actions">
        <button type="button" className="btn" onClick={() => {
          navigator.clipboard.writeText(config).then(() => setCopied(true), () => setCopied(false))
        }}>
          <span aria-live="polite">{copied ? t('assistants.copied') : t('assistants.copy')}</span>
        </button>
      </div>
      <p className="field__hint">{t('assistants.notice')}</p>
    </>
  )
}
