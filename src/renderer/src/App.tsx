import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type {
  AppSettings,
  DonationAppealInfo,
  ProviderManifest,
  UpdateReminderInfo,
  ProviderViewState,
} from '../../shared/contracts'
import { SettingsPanel } from './SettingsPanel'
import { ProviderForm } from './ProviderForm'
import { AboutPanel } from './AboutPanel'
import { ProviderDetailsPanel } from './ProviderDetailsPanel'
import { ConfirmDialog } from './ConfirmDialog'
import { LoadError } from './LoadError'
import { DonationAppeal } from './DonationAppeal'
import { UpdateReminder } from './UpdateReminder'
import { QuickSwitcher } from './QuickSwitcher'
import { I18nProvider, translate } from './i18n'
import { moveItem } from '../../shared/providerOrder'
import { ICONS, Icon } from './Icon'
import { useRovingToolbar } from './useRovingToolbar'
import { shortcutLabel, shortcutAria } from './shortcuts'

type Modal =
  | { kind: 'none' }
  | { kind: 'settings' }
  | { kind: 'about' }
  | { kind: 'create' }
  | { kind: 'edit'; provider: ProviderManifest }
  | { kind: 'details'; provider: ProviderManifest }
  | { kind: 'confirm'; action: 'delete' | 'reset'; provider: ProviderManifest }
  | { kind: 'appeal'; info: DonationAppealInfo }
  | { kind: 'update'; info: UpdateReminderInfo }
  | { kind: 'switcher' }

type Notice = Extract<Modal, { kind: 'appeal' | 'update' }>

/** True when the pointer is over the lower half of a sidebar row: drop after it. */
const isLowerHalf = (event: React.DragEvent<HTMLElement>) => {
  const rect = event.currentTarget.getBoundingClientRect()
  return event.clientY > rect.top + rect.height / 2
}

function App(): JSX.Element {
  const [providers, setProviders] = useState<ProviderManifest[]>([])
  const [activeProviderId, setActiveProviderId] = useState<string | null>(null)
  const [viewState, setViewState] = useState<ProviderViewState | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [modal, setModal] = useState<Modal>({ kind: 'none' })
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const webviewHostRef = useRef<HTMLDivElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const noticesAsked = useRef(false)
  const [statusHeld, setStatusHeld] = useState(false)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const toolbarKeys = useRovingToolbar(toolbarRef)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null)
  /** Provider whose sidebar button takes the focus back after a keyboard move. */
  const refocusId = useRef<string | null>(null)
  const providersRef = useRef(providers)
  providersRef.current = providers
  const modalRef = useRef(modal)
  modalRef.current = modal
  const [pendingNotice, setPendingNotice] = useState<Notice | null>(null)
  /** Provider an assistant asked to show: it waits while a dialog is open. */
  const [requestedId, setRequestedId] = useState<string | null>(null)

  const locale = settings?.locale ?? 'it'
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) =>
      translate(locale, key, vars),
    [locale]
  )

  const reloadProviders = useCallback(async () => {
    try {
      const list = await window.glaia.providers.list()
      setProviders(list)
    } catch (err) {
      window.glaia?.log.error('failed to load providers', String(err))
    }
  }, [])

  const reloadSettings = useCallback(async () => {
    try {
      const s = await window.glaia.settings.get()
      setSettings(s)
      if (s.selectedProviderId) {
        setActiveProviderId(s.selectedProviderId)
      }
    } catch (err) {
      window.glaia?.log.error('failed to load settings', String(err))
    }
  }, [])

  useEffect(() => {
    void reloadProviders()
    void reloadSettings()
    const unsubscribe = window.glaia.providerView.onStateChanged((state) => {
      setViewState(state)
    })
    const unsubscribeSettings = window.glaia.settings.onChanged(setSettings)
    // Ctrl+K opens the switcher, or closes it when open. Another dialog wins.
    const unsubscribeSwitcher = window.glaia.app.onQuickSwitcher(() => {
      setModal((current) => {
        if (current.kind === 'none') return { kind: 'switcher' }
        if (current.kind === 'switcher') return { kind: 'none' }
        return current
      })
    })
    // Ctrl+1…9 opens the provider at that position, unless a dialog is open.
    const unsubscribeShortcut = window.glaia.app.onProviderShortcut((index) => {
      const provider = providersRef.current[index]
      if (provider && modalRef.current.kind === 'none') void selectRef.current(provider)
    })
    const unsubscribeProviders = window.glaia.providers.onChanged(setProviders)
    const unsubscribeShow = window.glaia.providers.onShow(setRequestedId)
    return () => {
      unsubscribe()
      unsubscribeSettings()
      unsubscribeSwitcher()
      unsubscribeShortcut()
      unsubscribeProviders()
      unsubscribeShow()
    }
  }, [reloadProviders, reloadSettings])

  // Startup notices, asked once after settings (and so the locale) are known.
  // At most one per startup: the monthly donation appeal wins, the six-monthly
  // update reminder waits for a later launch. The main process decides and
  // records both.
  useEffect(() => {
    if (!settings || noticesAsked.current) return
    noticesAsked.current = true
    const ask = async () => {
      const appeal = await window.glaia.app.donationAppeal()
      if (appeal.show) return setPendingNotice({ kind: 'appeal', info: appeal })
      const update = await window.glaia.app.updateReminder()
      if (update.show) setPendingNotice({ kind: 'update', info: update })
    }
    ask().catch((err) => window.glaia?.log.warn('startup notice check failed', String(err)))
  }, [settings])

  // Never cover another dialog: a notice waits until none is open.
  useEffect(() => {
    if (!pendingNotice || modal.kind !== 'none') return
    setModal(pendingNotice)
    setPendingNotice(null)
  }, [pendingNotice, modal.kind])

  // Keep main process informed of the host element's layout rect so the
  // native WebContentsView sits exactly inside .webview-host.
  useEffect(() => {
    const el = webviewHostRef.current
    if (!el) return
    let frame = 0
    const send = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect()
        void window.glaia.providerView.setBounds({
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        })
      })
    }
    send()
    const ro = new ResizeObserver(send)
    ro.observe(el)
    window.addEventListener('resize', send)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      ro.disconnect()
      window.removeEventListener('resize', send)
    }
  }, [])

  // Hide the native WebContentsView when a modal is open, no provider is
  // active or its page did not load, so that Glaia's own interface shows.
  const loadFailed = Boolean(viewState?.lastErrorCode)
  useEffect(() => {
    const shouldShow = activeProviderId !== null && modal.kind === 'none' && !loadFailed
    void window.glaia.providerView.setVisible(shouldShow)
  }, [activeProviderId, modal.kind, loadFailed])

  // While a dialog is open the rest of the shell is inert: no focus, no clicks,
  // hidden from screen readers (WCAG 2.4.3, 4.1.2). A layout effect, so the
  // shell is interactive again before a closing dialog gives focus back.
  useLayoutEffect(() => {
    const inert = modal.kind !== 'none'
    for (const el of [sidebarRef.current, mainRef.current]) if (el) el.inert = inert
  }, [modal.kind])

  // Status messages fade after a while, but never while the pointer or the
  // focus is on them (WCAG 2.2.1); they can also be closed at once.
  useEffect(() => {
    if (!statusMessage || statusHeld) return
    const id = window.setTimeout(() => setStatusMessage(null), 6000)
    return () => window.clearTimeout(id)
  }, [statusMessage, statusHeld])

  // A dialog unmounts the notice without mouseleave or blur: release the hold.
  useEffect(() => {
    if (modal.kind !== 'none') setStatusHeld(false)
  }, [modal.kind])

  const dismissStatus = () => {
    setStatusMessage(null)
    setStatusHeld(false)
    addButtonRef.current?.focus()
  }

  // Apply theme + a11y attributes to <html>
  useEffect(() => {
    if (!settings) return
    const root = document.documentElement
    const resolveTheme = () => {
      if (settings.theme === 'system') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
      }
      return settings.theme
    }
    root.lang = settings.locale
    root.dataset.theme = resolveTheme()
    root.dataset.compact = settings.compactSidebar ? 'true' : 'false'
    root.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false'
  }, [settings])

  const handleSelect = async (provider: ProviderManifest) => {
    try {
      setActiveProviderId(provider.id)
      setViewState(null)
      await window.glaia.providerView.open(provider.id)
    } catch (err) {
      window.glaia?.log.error('failed to open provider', String(err))
    }
  }

  const handleCreate = async (provider: ProviderManifest) => {
    await window.glaia.providers.create(provider)
    await reloadProviders()
    setStatusMessage(t('status.providerCreated', { name: provider.name }))
  }

  const handleUpdate = async (provider: ProviderManifest) => {
    await window.glaia.providers.update(provider)
    await reloadProviders()
    setStatusMessage(t('status.providerUpdated', { name: provider.name }))
  }

  const selectRef = useRef(handleSelect)
  selectRef.current = handleSelect

  useEffect(() => {
    if (!requestedId || modal.kind !== 'none') return
    const provider = providers.find((p) => p.id === requestedId)
    // Just added: its row comes with the new list.
    if (!provider) return
    setRequestedId(null)
    void selectRef.current(provider)
  }, [requestedId, modal.kind, providers])

  // Optimistic: the sidebar moves at once, the main process saves the order.
  const saveOrder = async (next: ProviderManifest[], moved: ProviderManifest) => {
    setProviders(next)
    try {
      setProviders(await window.glaia.providers.reorder(next.map((p) => p.id)))
      setStatusMessage(
        t('sidebar.moved', {
          name: moved.name,
          position: next.findIndex((p) => p.id === moved.id) + 1,
          total: next.length,
        })
      )
    } catch (err) {
      window.glaia?.log.error('failed to save provider order', String(err))
      await reloadProviders()
      setStatusMessage(t('sidebar.moveFailed'))
    }
  }

  const moveProvider = (provider: ProviderManifest, delta: number) => {
    const from = providers.findIndex((p) => p.id === provider.id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= providers.length) return
    void saveOrder(moveItem(providers, from, to), provider)
  }

  const dropOn = (target: ProviderManifest, after: boolean) => {
    const from = providers.findIndex((p) => p.id === dragId)
    let to = providers.findIndex((p) => p.id === target.id) + (after ? 1 : 0)
    if (from < to) to -= 1
    setDragId(null)
    setDropTarget(null)
    const moved = providers[from]
    if (moved && to !== from) void saveOrder(moveItem(providers, from, to), moved)
  }

  // Keep the focus on a provider moved with Alt+arrows: reordering keyed
  // rows moves the focused button in the DOM, which drops its focus.
  useEffect(() => {
    const id = refocusId.current
    if (!id) return
    refocusId.current = null
    sidebarRef.current
      ?.querySelector<HTMLElement>(`[data-provider-id="${CSS.escape(id)}"] .provider-row__select`)
      ?.focus()
  }, [providers])

  const removeProvider = async (provider: ProviderManifest) => {
    await window.glaia.providers.delete(provider.id)
    if (activeProviderId === provider.id) setActiveProviderId(null)
    await reloadProviders()
    setStatusMessage(t('status.providerRemoved', { name: provider.name }))
    setModal({ kind: 'none' })
  }

  const resetSession = async (provider: ProviderManifest) => {
    await window.glaia.providers.resetSession(provider.id)
    setStatusMessage(t('status.sessionReset', { name: provider.name }))
    setModal({ kind: 'none' })
  }

  const runDestructive = (action: 'delete' | 'reset', provider: ProviderManifest) =>
    action === 'delete' ? removeProvider(provider) : resetSession(provider)

  /** Asks first, unless the person turned the question off. */
  const askDestructive = (action: 'delete' | 'reset', provider: ProviderManifest) => {
    if (settings?.confirmBeforeReset === false) void runDestructive(action, provider)
    else setModal({ kind: 'confirm', action, provider })
  }

  const handleExport = async () => {
    const ok = await window.glaia.providers.export()
    if (ok) setStatusMessage(t('status.catalogExported'))
  }

  const handleImport = async () => {
    try {
      const result = await window.glaia.providers.import()
      if (result) {
        await reloadProviders()
        setStatusMessage(
          t('status.importResult', {
            imported: result.imported,
            updated: result.updated,
            skipped: result.skipped,
          })
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('status.importFailed')
      setStatusMessage(msg)
    }
  }

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === activeProviderId) ?? null,
    [providers, activeProviderId]
  )

  const closeModal = () => setModal({ kind: 'none' })
  /** The provider as it is now: the dialog may have opened before a change. */
  const current = (provider: ProviderManifest) => providers.find((p) => p.id === provider.id) ?? provider

  return (
    <I18nProvider locale={locale}>
      <div className="app">
      <aside ref={sidebarRef} className="sidebar" aria-label={t('app.providerCatalog')}>
        <div className="sidebar__header">
          <h1 className="sidebar__brand">{t('app.brand')}</h1>
          <div className="sidebar__actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => setModal({ kind: 'about' })}
              aria-label={t('sidebar.aboutAria')}
              title={t('sidebar.about')}
            >
              <Icon path={ICONS.info} size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() => setModal({ kind: 'settings' })}
              aria-label={t('sidebar.settingsAria')}
              title={t('sidebar.settings')}
            >
              <Icon path={ICONS.settings} size={18} />
            </button>
          </div>
        </div>

        <div className="sidebar__actions">
          <button
            type="button"
            className="btn"
            onClick={handleImport}
            aria-label={t('sidebar.importAria')}
          >
            {t('sidebar.import')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleExport}
            aria-label={t('sidebar.exportAria')}
          >
            {t('sidebar.export')}
          </button>
        </div>

        <p className="sidebar__section-label">{t('sidebar.providers')}</p>
        <p id="provider-order-hint" className="sr-only">
          {t('sidebar.reorderHint')}
        </p>
        <nav
          className="sidebar__nav"
          aria-label={t('app.providersAvailable')}
          aria-describedby="provider-order-hint"
        >
          {providers.length === 0 ? (
            <p className="sidebar__empty">{t('sidebar.empty')}</p>
          ) : (
            <ul className="sidebar__list">
              {providers.map((p, index) => {
                const shortcut = shortcutLabel(index)
                return (
                  <li
                    key={p.id}
                    className="provider-row"
                    data-provider-id={p.id}
                    data-active={p.id === activeProviderId ? 'true' : 'false'}
                    data-dragging={p.id === dragId ? 'true' : undefined}
                    data-drop={dropTarget?.id === p.id ? (dropTarget.after ? 'after' : 'before') : undefined}
                    draggable
                    onDragStart={(event) => {
                      setDragId(p.id)
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', p.id)
                    }}
                    onDragOver={(event) => {
                      if (!dragId) return
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'move'
                      const after = isLowerHalf(event)
                      if (dropTarget?.id !== p.id || dropTarget.after !== after) setDropTarget({ id: p.id, after })
                    }}
                    onDrop={(event) => {
                      if (!dragId) return
                      event.preventDefault()
                      dropOn(p, isLowerHalf(event))
                    }}
                    onDragEnd={() => {
                      setDragId(null)
                      setDropTarget(null)
                    }}
                  >
                    <button
                      type="button"
                      className="provider-row__select"
                      onClick={() => handleSelect(p)}
                      onKeyDown={(event) => {
                        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                        event.preventDefault()
                        refocusId.current = p.id
                        moveProvider(p, event.key === 'ArrowUp' ? -1 : 1)
                      }}
                      aria-current={p.id === activeProviderId ? 'page' : undefined}
                      aria-keyshortcuts={shortcutAria(index)}
                      title={shortcut ? t('sidebar.shortcutTitle', { name: p.name, shortcut }) : p.name}
                    >
                      {settings?.showProviderLabels === false ? p.id : p.name}
                    </button>
                    <div className="provider-row__menu">
                      <button
                        type="button"
                        className="icon-button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setModal({ kind: 'details', provider: p })
                        }}
                        aria-label={t('sidebar.detailsAria', { name: p.name })}
                        title={t('sidebar.details')}
                      >
                        <Icon path={ICONS.more} size={18} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </nav>

        {/* Visible copy of the status message. It lives in the sidebar because
            the native provider view covers the main area. The live region that
            announces it is at the root, outside the inert sidebar. */}
        {statusMessage && modal.kind === 'none' && (
          <div
            className="sidebar__notice"
            onMouseEnter={() => setStatusHeld(true)}
            onMouseLeave={() => setStatusHeld(false)}
            onFocus={() => setStatusHeld(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setStatusHeld(false)
            }}
          >
            <p>{statusMessage}</p>
            <button
              type="button"
              className="icon-button sidebar__notice-close"
              onClick={dismissStatus}
              aria-label={t('app.dismissStatus')}
              title={t('app.dismissStatus')}
            >
              <Icon path={ICONS.close} size={16} />
            </button>
          </div>
        )}

        <button
          ref={addButtonRef}
          type="button"
          className="btn btn--primary"
          onClick={() => setModal({ kind: 'create' })}
        >
          {t('sidebar.add')}
        </button>
      </aside>

      <main ref={mainRef} className="main" aria-label={t('app.providerArea')}>
        {activeProvider && (
          <div
            ref={toolbarRef}
            className="toolbar"
            role="toolbar"
            aria-label={t('app.navCommands')}
            onKeyDown={toolbarKeys.onKeyDown}
            onFocus={toolbarKeys.onFocus}
          >
            <div className="toolbar__group">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={!viewState?.canGoBack}
                onClick={() => window.glaia.providerView.navigateBack()}
                aria-label={t('toolbar.back')}
                title={t('toolbar.back')}
              >
                <Icon path={ICONS.back} size={18} />
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={!viewState?.canGoForward}
                onClick={() => window.glaia.providerView.navigateForward()}
                aria-label={t('toolbar.forward')}
                title={t('toolbar.forward')}
              >
                <Icon path={ICONS.forward} size={18} />
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => window.glaia.providerView.reload()}
                aria-label={t('toolbar.reload')}
                title={t('toolbar.reload')}
              >
                <Icon path={ICONS.reload} size={18} />
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => window.glaia.providerView.goHome()}
                aria-label={t('toolbar.homeAria')}
                title={t('toolbar.home')}
              >
                <Icon path={ICONS.home} size={18} />
              </button>
            </div>
            <div className="toolbar__divider" aria-hidden="true" />
            <div
              className="toolbar__url"
              title={viewState?.currentUrl ?? activeProvider.startUrl}
            >
              {viewState?.currentUrl ?? activeProvider.startUrl}
            </div>
            <div className="toolbar__divider" aria-hidden="true" />
            <div className="toolbar__group">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => window.glaia.providerView.hardReload()}
                aria-label={t('toolbar.hardReloadAria')}
                title={t('toolbar.hardReload')}
              >
                <Icon path={ICONS.hardReload} size={18} />
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => window.glaia.providerView.openExternal()}
                aria-label={t('toolbar.openExternalAria')}
                title={t('toolbar.openExternal')}
              >
                <Icon path={ICONS.external} size={18} />
              </button>
            </div>
            <span className="toolbar__status" aria-live="polite">
              {viewState?.isLoading ? t('toolbar.loading') : ''}
            </span>
            {viewState?.isLoading && (
              <div className="toolbar__progress" aria-hidden="true" />
            )}
          </div>
        )}
        <div className="webview-host" ref={webviewHostRef}>
          {activeProvider && viewState && loadFailed && (
            <LoadError name={activeProvider.name} state={viewState} />
          )}
          {!activeProvider && (
            <div className="webview-host__placeholder">
              <div className="empty-state">
                <div className="empty-state__badge" aria-hidden="true">
                  G
                </div>
                <h2>{t('app.welcomeTitle')}</h2>
                <p>{t('app.welcomeBody')}</p>
                <div className="empty-state__cta">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModal({ kind: 'create' })}
                  >
                    {t('sidebar.add')}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModal({ kind: 'about' })}
                  >
                    {t('sidebar.about')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {modal.kind === 'settings' && settings && (
        <SettingsPanel
          settings={settings}
          onClose={closeModal}
          onChange={setSettings}
        />
      )}
      {modal.kind === 'about' && <AboutPanel onClose={closeModal} />}
      {modal.kind === 'appeal' && <DonationAppeal info={modal.info} onClose={closeModal} />}
      {modal.kind === 'switcher' && (
        <QuickSwitcher
          providers={providers}
          activeProviderId={activeProviderId}
          showLabels={settings?.showProviderLabels !== false}
          onClose={closeModal}
          onSelect={(provider) => {
            closeModal()
            void handleSelect(provider)
          }}
        />
      )}
      {modal.kind === 'update' && (
        <UpdateReminder
          info={modal.info}
          onClose={closeModal}
          onOpened={() => {
            closeModal()
            setStatusMessage(t('update.opened'))
          }}
        />
      )}
      {modal.kind === 'create' && (
        <ProviderForm
          onClose={closeModal}
          onSubmit={handleCreate}
          existingIds={providers.map((p) => p.id)}
        />
      )}
      {modal.kind === 'edit' && (
        <ProviderForm
          initial={current(modal.provider)}
          onClose={closeModal}
          onSubmit={handleUpdate}
          existingIds={providers.map((p) => p.id)}
        />
      )}
      {modal.kind === 'details' && (
        <ProviderDetailsPanel
          provider={current(modal.provider)}
          onClose={closeModal}
          onEdit={() => setModal({ kind: 'edit', provider: current(modal.provider) })}
          onDelete={() => askDestructive('delete', modal.provider)}
          onResetSession={() => askDestructive('reset', modal.provider)}
          position={providers.findIndex((p) => p.id === modal.provider.id) + 1}
          total={providers.length}
          onMove={(delta) => moveProvider(modal.provider, delta)}
        />
      )}
      {modal.kind === 'confirm' && (
        <ConfirmDialog
          title={t(`confirm.${modal.action}Title`, { name: modal.provider.name })}
          body={t(`confirm.${modal.action}Body`)}
          confirmLabel={t(modal.action === 'delete' ? 'details.remove' : 'details.resetLocal')}
          onConfirm={() => void runDestructive(modal.action, modal.provider)}
          onCancel={() => setModal({ kind: 'details', provider: modal.provider })}
        />
      )}

      {/* Always mounted so screen readers announce each new message (WCAG 4.1.3). */}
      <div role="status" aria-live="polite" className="sr-only">
        {statusMessage ?? ''}
      </div>
      </div>
    </I18nProvider>
  )
}

export default App
