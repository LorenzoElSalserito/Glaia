import type {
  AppSettings,
  AssistantLaunch,
  DonationAmount,
  DonationAppealInfo,
  ProviderManifest,
  ProviderViewBounds,
  ProviderViewState,
  UpdateReminderInfo,
} from '../shared/contracts'

export interface ImportResult {
  imported: number
  updated: number
  skipped: number
}

export interface GlaiaApi {
  app: {
    getVersion: () => Promise<string>
    reportBug: () => Promise<boolean>
    donationAppeal: () => Promise<DonationAppealInfo>
    donate: (amount?: DonationAmount) => Promise<boolean>
    updateReminder: () => Promise<UpdateReminderInfo>
    openReleases: () => Promise<boolean>
    /** Ctrl+K (Cmd+K on macOS) or the menu item: toggles the quick switcher. */
    onQuickSwitcher: (callback: () => void) => () => void
    /** Ctrl+1…9 (Cmd+1…9 on macOS): index 0…8 in the catalog order. */
    onProviderShortcut: (callback: (index: number) => void) => () => void
  }
  providers: {
    list: () => Promise<ProviderManifest[]>
    create: (provider: ProviderManifest) => Promise<ProviderManifest>
    update: (provider: ProviderManifest) => Promise<ProviderManifest>
    delete: (providerId: string) => Promise<boolean>
    resetSession: (providerId: string) => Promise<boolean>
    export: () => Promise<boolean>
    import: () => Promise<ImportResult | null>
    /** Saves the catalog in this order; `ids` must list every provider once. */
    reorder: (ids: string[]) => Promise<ProviderManifest[]>
    /** An assistant changed the catalog: the new list. */
    onChanged: (callback: (providers: ProviderManifest[]) => void) => () => void
    /** An assistant asked to show this provider. */
    onShow: (callback: (providerId: string) => void) => () => void
  }
  assistants: {
    /** How an assistant starts Glaia's server; puts the server in place. */
    launch: () => Promise<AssistantLaunch>
  }
  providerView: {
    open: (providerId: string) => Promise<boolean>
    close: () => Promise<boolean>
    reload: () => Promise<void>
    hardReload: () => Promise<void>
    navigateBack: () => Promise<void>
    navigateForward: () => Promise<void>
    goHome: () => Promise<void>
    openExternal: () => Promise<void>
    setBounds: (bounds: ProviderViewBounds) => Promise<void>
    setVisible: (visible: boolean) => Promise<void>
    onStateChanged: (
      callback: (state: ProviderViewState | null) => void
    ) => () => void
  }
  settings: {
    onChanged: (callback: (settings: AppSettings) => void) => () => void
    get: () => Promise<AppSettings>
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>
  }
  log: {
    debug: (message: string, data?: unknown) => void
    info: (message: string, data?: unknown) => void
    warn: (message: string, data?: unknown) => void
    error: (message: string, data?: unknown) => void
  }
}

declare global {
  interface Window {
    glaia: GlaiaApi
  }
}
