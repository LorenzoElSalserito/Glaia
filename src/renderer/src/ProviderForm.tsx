import React, { useEffect, useId, useRef, useState } from 'react'
import type { ProviderManifest } from '../../shared/contracts'
import { useT } from './i18n'
import { useModalDialog } from './useModalDialog'

interface ProviderFormProps {
  initial?: ProviderManifest | null
  onClose: () => void
  onSubmit: (provider: ProviderManifest) => Promise<void>
  /** Ids already in the catalog: a new provider cannot reuse one. */
  existingIds: string[]
}

type Field = 'name' | 'id' | 'url' | 'partition'
type FieldErrors = Partial<Record<Field, string>>
const FIELD_ORDER: Field[] = ['name', 'id', 'url', 'partition']

function isParsableUrl(value: string): boolean {
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

export function ProviderForm({
  initial,
  onClose,
  onSubmit,
  existingIds,
}: ProviderFormProps): JSX.Element {
  const isEdit = Boolean(initial)
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const trapFocus = useModalDialog(dialogRef, null)
  const t = useT()

  const [name, setName] = useState(initial?.name ?? '')
  const [id, setId] = useState(initial?.id ?? '')
  const [startUrl, setStartUrl] = useState(initial?.startUrl ?? 'https://')
  const [partition, setPartition] = useState(initial?.partition ?? '')
  const [allowPopups, setAllowPopups] = useState(initial?.allowPopups ?? false)
  const [allowNotifications, setAllowNotifications] = useState(
    initial?.allowNotifications ?? false
  )
  const [allowClipboardRead, setAllowClipboardRead] = useState(
    initial?.allowClipboardRead ?? false
  )
  const [allowClipboardWrite, setAllowClipboardWrite] = useState(
    initial?.allowClipboardWrite ?? true
  )
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const idRef = useRef<HTMLInputElement>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const partitionRef = useRef<HTMLInputElement>(null)
  const fieldRefs: Record<Field, React.RefObject<HTMLInputElement>> = {
    name: nameRef,
    id: idRef,
    url: urlRef,
    partition: partitionRef,
  }

  const clearError = (field: Field) =>
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })

  /** Props that tie an input to its hint and, when invalid, its message (WCAG 3.3.1). */
  const describe = (field: Field, hintId?: string) => ({
    'aria-invalid': fieldErrors[field] ? (true as const) : undefined,
    'aria-describedby':
      [fieldErrors[field] ? `provider-${field}-error` : null, hintId].filter(Boolean).join(' ') || undefined,
  })

  const fieldError = (field: Field) =>
    fieldErrors[field] ? (
      <span id={`provider-${field}-error`} className="field__message">
        {fieldErrors[field]}
      </span>
    ) : null

  useEffect(() => {
    nameRef.current?.focus()
  }, [])

  useEffect(() => {
    if (isEdit) return
    const slug = slugify(name)
    setId(slug)
    if (slug) setPartition(`persist:provider.${slug}.default`)
  }, [name, isEdit])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const finalId = isEdit ? initial!.id : id || slugify(name)
    const finalPartition = partition.trim() || `persist:provider.${finalId}.default`
    const url = startUrl.trim()

    const errors: FieldErrors = {}
    if (!name.trim()) errors.name = t('form.errNameRequired')
    // The id comes from the name: with no name, the name error says it all.
    if (!finalId && (isEdit || name.trim())) errors.id = t('form.errIdRequired')
    else if (!isEdit && existingIds.includes(finalId)) errors.id = t('form.errIdTaken')
    if (!url.startsWith('https://')) errors.url = t('form.errHttps')
    else if (!isParsableUrl(url)) errors.url = t('form.errUrlInvalid')
    if (!finalPartition.startsWith('persist:provider.')) errors.partition = t('form.errPartition')

    setFieldErrors(errors)
    const firstInvalid = FIELD_ORDER.find((field) => errors[field])
    if (firstInvalid) {
      fieldRefs[firstInvalid].current?.focus()
      return
    }

    setSubmitting(true)
    try {
      const provider: ProviderManifest = {
        schemaVersion: '1.0',
        id: finalId,
        name: name.trim(),
        startUrl: url,
        partition: finalPartition.trim(),
        allowPopups,
        allowNotifications,
        allowClipboardRead,
        allowClipboardWrite,
        userAgentMode: 'default',
        enabled,
      }

      await onSubmit(provider)
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : t('form.errGeneric')
      setError(message)
    } finally {
      setSubmitting(false)
    }
  }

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
        <h2 id={titleId}>
          {isEdit ? t('form.editTitle') : t('form.createTitle')}
        </h2>

        {error && (
          <div className="field__error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="provider-name">{t('form.name')}</label>
            <input
              id="provider-name"
              ref={nameRef}
              type="text"
              required
              {...describe('name')}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                clearError('name')
                if (!isEdit) clearError('id')
              }}
              placeholder={t('form.namePlaceholder')}
              autoComplete="off"
            />
            {fieldError('name')}
          </div>

          <div className="field">
            <label htmlFor="provider-id">{t('form.id')}</label>
            <input
              id="provider-id"
              ref={idRef}
              {...describe('id', 'provider-id-hint')}
              type="text"
              required
              value={id}
              onChange={(e) => {
                setId(slugify(e.target.value))
                clearError('id')
              }}
              disabled={isEdit}
              placeholder={t('form.idPlaceholder')}
              autoComplete="off"
            />
            {fieldError('id')}
            <span id="provider-id-hint" className="field__hint">{t('form.idHint')}</span>
          </div>

          <div className="field">
            <label htmlFor="provider-url">{t('form.url')}</label>
            <input
              id="provider-url"
              ref={urlRef}
              {...describe('url')}
              type="url"
              required
              value={startUrl}
              onChange={(e) => {
                setStartUrl(e.target.value)
                clearError('url')
              }}
              placeholder={t('form.urlPlaceholder')}
              autoComplete="off"
            />
            {fieldError('url')}
          </div>

          <div className="field">
            <label htmlFor="provider-partition">{t('form.partition')}</label>
            <input
              id="provider-partition"
              ref={partitionRef}
              {...describe('partition', 'provider-partition-hint')}
              type="text"
              required
              value={partition}
              onChange={(e) => {
                setPartition(e.target.value)
                clearError('partition')
              }}
              placeholder={t('form.partitionPlaceholder')}
              autoComplete="off"
            />
            {fieldError('partition')}
            <span id="provider-partition-hint" className="field__hint">{t('form.partitionHint')}</span>
          </div>

          <fieldset className="fieldset">
            <legend>{t('form.permissions')}</legend>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allowPopups}
                onChange={(e) => setAllowPopups(e.target.checked)}
              />
              {t('form.allowPopups')}
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allowNotifications}
                onChange={(e) => setAllowNotifications(e.target.checked)}
              />
              {t('form.allowNotifications')}
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allowClipboardRead}
                onChange={(e) => setAllowClipboardRead(e.target.checked)}
              />
              {t('form.allowClipboardRead')}
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allowClipboardWrite}
                onChange={(e) => setAllowClipboardWrite(e.target.checked)}
              />
              {t('form.allowClipboardWrite')}
            </label>
          </fieldset>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            {t('form.enabled')}
          </label>

          <div className="modal__actions">
            <button type="button" className="btn" onClick={onClose}>
              {t('form.cancel')}
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={submitting}
            >
              {submitting
                ? t('form.saving')
                : isEdit
                  ? t('form.saveChanges')
                  : t('form.saveProvider')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
