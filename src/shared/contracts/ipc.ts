import type { ProviderManifest, ProviderViewState } from './provider'
import type { AppSettings } from './settings'

export const IpcChannels = {
  ProvidersList: 'providers:list',
  ProvidersCreate: 'providers:create',
  ProvidersUpdate: 'providers:update',
  ProvidersDelete: 'providers:delete',
  ProvidersResetSession: 'providers:reset-session',
  ProvidersExport: 'providers:export',
  ProvidersImport: 'providers:import',
  ProvidersReorder: 'providers:reorder',

  /** main → renderer: an assistant changed the catalog; carries the new list. */
  ProvidersChanged: 'providers:changed',

  ProviderViewOpen: 'provider-view:open',
  ProviderViewClose: 'provider-view:close',
  ProviderViewReload: 'provider-view:reload',
  ProviderViewHardReload: 'provider-view:hard-reload',
  ProviderViewBack: 'provider-view:navigate-back',
  ProviderViewForward: 'provider-view:navigate-forward',
  ProviderViewGoHome: 'provider-view:go-home',
  ProviderViewOpenExternal: 'provider-view:open-external',
  ProviderViewState: 'provider-view:state-changed',
  ProviderViewSetBounds: 'provider-view:set-bounds',
  ProviderViewSetVisible: 'provider-view:set-visible',

  SettingsChanged: 'settings:changed',
  SettingsGet: 'settings:get',
  SettingsUpdate: 'settings:update',

  AppGetVersion: 'app:get-version',
  AppReportBug: 'app:report-bug',
  AppDonationAppeal: 'app:donation-appeal',
  AppDonate: 'app:donate',
  AppUpdateReminder: 'app:update-reminder',
  AppOpenReleases: 'app:open-releases',
  /** main → renderer: Ctrl+K pressed in the shell or in the provider view (before-input-event). */
  QuickSwitcherToggle: 'quick-switcher:toggle',
  /** main → renderer: Ctrl+1…9, with the index (0…8) of the provider to open. */
  ProviderShortcut: 'provider:shortcut',
  /** main → renderer: an assistant asked to show this provider (its id). */
  ProviderShow: 'provider:show',
  AssistantsLaunch: 'assistants:launch',
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]

export interface ProviderListResponse {
  providers: ProviderManifest[]
}

export interface ResetProviderSessionRequest {
  providerId: string
}

export type SettingsGetResponse = AppSettings
export type SettingsUpdateRequest = Partial<AppSettings>

export type ProviderViewStateEvent = ProviderViewState

export interface ProviderViewBounds {
  x: number
  y: number
  width: number
  height: number
}
