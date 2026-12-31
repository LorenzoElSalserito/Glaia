"use strict";
const electron = require("electron");
const path = require("path");
const fs = require("fs");
const zod = require("zod");
const util = require("util");
const version = "0.2.3";
const packageJson = {
  version
};
const providerIdRegex = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const ProviderManifestSchema = zod.z.object({
  schemaVersion: zod.z.literal("1.0"),
  id: zod.z.string().min(1).max(64).regex(providerIdRegex, "id must be lowercase kebab-case"),
  name: zod.z.string().min(1).max(100),
  startUrl: zod.z.string().url().refine((u) => u.startsWith("https://"), "startUrl must use https"),
  partition: zod.z.string().startsWith(
    "persist:provider.",
    'partition must start with "persist:provider."'
  ),
  homeUrl: zod.z.string().url().refine((u) => u.startsWith("https://"), "homeUrl must use https").optional(),
  description: zod.z.string().max(500).optional(),
  allowPopups: zod.z.boolean().default(false),
  allowNotifications: zod.z.boolean().default(false),
  allowClipboardRead: zod.z.boolean().default(false),
  allowClipboardWrite: zod.z.boolean().default(false),
  externalUrlPatterns: zod.z.array(zod.z.string()).optional(),
  allowedHosts: zod.z.array(zod.z.string()).optional(),
  userAgentMode: zod.z.enum(["default", "custom"]).default("default"),
  customUserAgent: zod.z.string().optional(),
  enabled: zod.z.boolean().default(true)
});
const ProviderCatalogSchema = zod.z.object({
  schemaVersion: zod.z.literal("1.0"),
  exportedAt: zod.z.string().datetime(),
  providers: zod.z.array(ProviderManifestSchema)
});
const GUI_ZOOM_FACTORS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const GuiZoomSchema = zod.z.union([zod.z.literal(0.25), zod.z.literal(0.5), zod.z.literal(0.75), zod.z.literal(1), zod.z.literal(1.25), zod.z.literal(1.5), zod.z.literal(1.75), zod.z.literal(2)]);
const AppSettingsSchema = zod.z.object({
  schemaVersion: zod.z.literal("1.0"),
  locale: zod.z.enum(["it", "en"]).default("it"),
  zoomFactor: GuiZoomSchema.default(1),
  theme: zod.z.enum(["system", "light", "dark"]).default("system"),
  selectedProviderId: zod.z.string().nullable().default(null),
  compactSidebar: zod.z.boolean().default(false),
  showProviderLabels: zod.z.boolean().default(true),
  reducedMotion: zod.z.boolean().default(false),
  confirmBeforeReset: zod.z.boolean().default(true),
  /** What an AI assistant on this computer may do with the catalog, through the MCP server. */
  assistantAccess: zod.z.enum(["off", "read", "write"]).default("off")
});
const IpcChannels = {
  ProvidersList: "providers:list",
  ProvidersCreate: "providers:create",
  ProvidersUpdate: "providers:update",
  ProvidersDelete: "providers:delete",
  ProvidersResetSession: "providers:reset-session",
  ProvidersExport: "providers:export",
  ProvidersImport: "providers:import",
  ProvidersReorder: "providers:reorder",
  /** main → renderer: an assistant changed the catalog; carries the new list. */
  ProvidersChanged: "providers:changed",
  ProviderViewOpen: "provider-view:open",
  ProviderViewClose: "provider-view:close",
  ProviderViewReload: "provider-view:reload",
  ProviderViewHardReload: "provider-view:hard-reload",
  ProviderViewBack: "provider-view:navigate-back",
  ProviderViewForward: "provider-view:navigate-forward",
  ProviderViewGoHome: "provider-view:go-home",
  ProviderViewOpenExternal: "provider-view:open-external",
  ProviderViewState: "provider-view:state-changed",
  ProviderViewSetBounds: "provider-view:set-bounds",
  ProviderViewSetVisible: "provider-view:set-visible",
  SettingsChanged: "settings:changed",
  SettingsGet: "settings:get",
  SettingsUpdate: "settings:update",
  AppGetVersion: "app:get-version",
  AppReportBug: "app:report-bug",
  AppDonationAppeal: "app:donation-appeal",
  AppDonate: "app:donate",
  AppUpdateReminder: "app:update-reminder",
  AppOpenReleases: "app:open-releases",
  /** main → renderer: Ctrl+K pressed in the shell or in the provider view (before-input-event). */
  QuickSwitcherToggle: "quick-switcher:toggle",
  /** main → renderer: Ctrl+1…9, with the index (0…8) of the provider to open. */
  ProviderShortcut: "provider:shortcut",
  /** main → renderer: an assistant asked to show this provider (its id). */
  ProviderShow: "provider:show",
  AssistantsLaunch: "assistants:launch"
};
const DONATION_AMOUNTS = [5, 10, 25, 50];
const monthKey$1 = zod.z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const DonationAppealStateSchema = zod.z.object({
  schemaVersion: zod.z.literal("1.0"),
  /** Month of the last appeal shown (or of the first launch), `YYYY-MM`. */
  lastMonth: monthKey$1.nullable().default(null),
  /** Month that `openedThisMonth` refers to. */
  openedMonth: monthKey$1.nullable().default(null),
  openedThisMonth: zod.z.number().int().nonnegative().default(0),
  /** Month that `openedPreviousMonth` refers to. */
  previousMonth: monthKey$1.nullable().default(null),
  openedPreviousMonth: zod.z.number().int().nonnegative().default(0),
  openedTotal: zod.z.number().int().nonnegative().default(0)
});
const UpdateReminderStateSchema = zod.z.object({
  schemaVersion: zod.z.literal("1.0"),
  /** When the reminder was last shown (ISO date), or null. */
  lastShownAt: zod.z.string().datetime().nullable().default(null)
});
const WAIT_MS = 20;
const STALE_MS = 5e3;
const isAbandoned = (lockPath) => fs.promises.stat(lockPath).then(({ mtimeMs }) => Math.abs(Date.now() - mtimeMs) > STALE_MS, () => false);
async function withFileLock(lockPath, work) {
  await fs.promises.mkdir(path.dirname(lockPath), { recursive: true });
  for (; ; ) {
    try {
      await (await fs.promises.open(lockPath, "wx")).close();
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (await isAbandoned(lockPath)) {
        await withFileLock(`${lockPath}.abandoned`, async () => {
          if (await isAbandoned(lockPath)) await fs.promises.rm(lockPath, { force: true });
        });
      } else await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    }
  }
  try {
    return await work();
  } finally {
    await fs.promises.rm(lockPath, { force: true });
  }
}
function applyOrder(items, ids) {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (ids.length !== items.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
    throw new Error("The new order must list every provider exactly once");
  }
  return ids.map((id) => byId.get(id));
}
const DEFAULT_PROVIDERS_INPUT = [
  {
    schemaVersion: "1.0",
    id: "chatgpt",
    name: "ChatGPT",
    startUrl: "https://chatgpt.com/",
    partition: "persist:provider.chatgpt.default"
  },
  {
    schemaVersion: "1.0",
    id: "gemini",
    name: "Gemini",
    startUrl: "https://gemini.google.com/",
    partition: "persist:provider.gemini.default"
  },
  {
    schemaVersion: "1.0",
    id: "microsoft-copilot",
    name: "Microsoft Copilot",
    startUrl: "https://copilot.microsoft.com/",
    partition: "persist:provider.copilot.default"
  },
  {
    schemaVersion: "1.0",
    id: "claude-ai",
    name: "Claude AI",
    startUrl: "https://claude.ai/",
    partition: "persist:provider.claude.default"
  },
  {
    schemaVersion: "1.0",
    id: "grok",
    name: "Grok",
    startUrl: "https://grok.com/",
    partition: "persist:provider.grok.default"
  },
  {
    schemaVersion: "1.0",
    id: "mistral-le-chat",
    name: "Mistral Le Chat",
    startUrl: "https://chat.mistral.ai/",
    partition: "persist:provider.mistral.default"
  },
  {
    schemaVersion: "1.0",
    id: "deepseek",
    name: "DeepSeek",
    startUrl: "https://chat.deepseek.com/",
    partition: "persist:provider.deepseek.default"
  },
  {
    schemaVersion: "1.0",
    id: "meta-ai",
    name: "Meta AI",
    startUrl: "https://www.meta.ai/",
    partition: "persist:provider.meta.default"
  },
  {
    schemaVersion: "1.0",
    id: "alibaba-qwen",
    name: "Alibaba Qwen",
    startUrl: "https://chat.qwen.ai/",
    partition: "persist:provider.qwen.default"
  },
  {
    schemaVersion: "1.0",
    id: "kimi",
    name: "Kimi",
    startUrl: "https://kimi.com/",
    partition: "persist:provider.kimi.default"
  },
  {
    schemaVersion: "1.0",
    id: "01-ai-wanzhi",
    name: "01.ai Wanzhi",
    startUrl: "https://www.01.ai/",
    partition: "persist:provider.wanzhi.default"
  },
  {
    schemaVersion: "1.0",
    id: "perplexity-ai",
    name: "Perplexity AI",
    startUrl: "https://www.perplexity.ai/",
    partition: "persist:provider.perplexity.default"
  },
  {
    schemaVersion: "1.0",
    id: "duck-ai",
    name: "Duck.ai",
    startUrl: "https://duck.ai/",
    partition: "persist:provider.duckai.default"
  },
  {
    schemaVersion: "1.0",
    id: "huggingchat",
    name: "HuggingChat",
    startUrl: "https://huggingface.co/chat",
    partition: "persist:provider.huggingchat.default"
  },
  {
    schemaVersion: "1.0",
    id: "pi-ai",
    name: "Pi AI",
    startUrl: "https://pi.ai/",
    partition: "persist:provider.pi.default"
  },
  {
    schemaVersion: "1.0",
    id: "groq",
    name: "Groq Console",
    startUrl: "https://console.groq.com/",
    partition: "persist:provider.groq.default"
  },
  {
    schemaVersion: "1.0",
    id: "ninja-ai",
    name: "Ninja AI",
    startUrl: "https://www.ninjatech.ai/",
    partition: "persist:provider.ninjaai.default"
  },
  {
    schemaVersion: "1.0",
    id: "cohere-coral",
    name: "Cohere Coral",
    startUrl: "https://cohere.com/",
    partition: "persist:provider.cohere.default"
  }
];
const DEFAULT_PROVIDERS = DEFAULT_PROVIDERS_INPUT.map(
  (input) => ProviderManifestSchema.parse(input)
);
class ProviderRegistry {
  /** `legacyPath`: where the catalog was kept before it moved to Documents. */
  constructor(catalogPath, legacyPath) {
    this.catalogPath = catalogPath;
    this.legacyPath = legacyPath;
  }
  providers = [];
  /** Whether the catalog was read at least once: only then is there something to change and save. */
  known = false;
  /** How the catalog on disk is kept before a change is saved over it; null when Glaia understands all of it. */
  aside = null;
  queue = Promise.resolve();
  async load() {
    this.known = true;
    try {
      const data = await fs.promises.readFile(this.catalogPath, "utf8");
      const parsed = JSON.parse(data);
      this.providers = this.parseProviders(parsed);
      const written = this.entriesIn(parsed);
      if (this.providers.length > 0) {
        if (this.providers.length < written) await this.keepAside(fs.promises.copyFile);
        return;
      }
      if (written > 0) await this.keepAside(fs.promises.rename);
      this.providers = [...DEFAULT_PROVIDERS];
      await this.save();
    } catch (e) {
      const err = e;
      if (err.code !== "ENOENT") {
        console.error("[registry] failed to read catalog", err);
        await this.keepAside(fs.promises.rename);
      }
      const migrated = await this.tryLoadLegacyCatalog();
      if (migrated) return;
      this.providers = [...DEFAULT_PROVIDERS];
      await this.save();
    }
  }
  /** Keeps a catalog Glaia cannot use, whole or in part, before a new one takes its place: the person's providers may still be in it. */
  async keepAside(how) {
    await how(this.catalogPath, `${this.catalogPath}.damaged`).catch((error) => {
      console.error("[registry] failed to keep the damaged catalog", error);
    });
  }
  async tryLoadLegacyCatalog() {
    if (!this.legacyPath || this.legacyPath === this.catalogPath) return false;
    try {
      const data = await fs.promises.readFile(this.legacyPath, "utf8");
      const parsed = JSON.parse(data);
      this.providers = this.parseProviders(parsed);
      if (this.providers.length === 0) return false;
      await this.save();
      return true;
    } catch {
      return false;
    }
  }
  /** How many entries a catalog holds, understood or not. One without a list counts as one. */
  entriesIn(raw) {
    const listed = raw?.providers;
    return Array.isArray(listed) ? listed.length : 1;
  }
  parseProviders(raw) {
    if (!raw || typeof raw !== "object") return [];
    const candidate = raw;
    if (!Array.isArray(candidate.providers)) return [];
    const valid = [];
    for (const entry of candidate.providers) {
      const result = ProviderManifestSchema.safeParse(entry);
      if (result.success) {
        valid.push(result.data);
      } else {
        const id = entry && typeof entry === "object" && "id" in entry ? String(entry.id) : "<unknown>";
        console.warn(
          `[registry] skipping invalid provider "${id}":`,
          result.error.flatten()
        );
      }
    }
    return valid;
  }
  enqueue(work) {
    const run = this.queue.then(work);
    this.queue = run.catch(() => {
    });
    return run;
  }
  /** False until a catalog was read: what `list` gives then says nothing about the one on disk. */
  get isKnown() {
    return this.known;
  }
  /** Takes the catalog from disk again, after the change in progress; true when another process had changed it. */
  refresh() {
    return this.enqueue(() => this.readAgain());
  }
  async readAgain() {
    let raw;
    try {
      raw = JSON.parse(await fs.promises.readFile(this.catalogPath, "utf8"));
    } catch (error) {
      this.aside = error.code === "ENOENT" ? null : fs.promises.rename;
      return false;
    }
    const providers = this.parseProviders(raw);
    const written = this.entriesIn(raw);
    this.aside = providers.length < written ? fs.promises.copyFile : null;
    if (providers.length === 0 && written > 0) return false;
    this.known = true;
    if (JSON.stringify(providers) === JSON.stringify(this.providers)) return false;
    this.providers = providers;
    return true;
  }
  /** One change at a time, on the catalog as it is on disk now. When `work` throws, nothing is saved. */
  change(work) {
    return this.enqueue(
      () => withFileLock(`${this.catalogPath}.lock`, async () => {
        await this.readAgain();
        if (!this.known) throw new Error("The catalog of providers cannot be read");
        const result = work();
        if (this.aside) await this.keepAside(this.aside);
        await this.save();
        return result;
      })
    );
  }
  list() {
    return [...this.providers];
  }
  get(providerId) {
    return this.providers.find((p) => p.id === providerId) ?? null;
  }
  async create(input) {
    const provider = ProviderManifestSchema.parse(input);
    return this.change(() => {
      if (this.providers.some((p) => p.id === provider.id)) {
        throw new Error(`Provider with id "${provider.id}" already exists`);
      }
      this.providers.push(provider);
      return provider;
    });
  }
  async update(input) {
    const provider = ProviderManifestSchema.parse(input);
    return this.change(() => {
      const index = this.providers.findIndex((p) => p.id === provider.id);
      if (index < 0) {
        throw new Error(`Provider with id "${provider.id}" not found`);
      }
      this.providers[index] = provider;
      return provider;
    });
  }
  async delete(providerId) {
    return this.change(() => {
      const before = this.providers.length;
      this.providers = this.providers.filter((p) => p.id !== providerId);
      return this.providers.length !== before;
    });
  }
  /** Saves a new order; `ids` must list every provider exactly once. */
  async reorder(ids) {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
      throw new Error("The new order must be a list of provider ids");
    }
    return this.change(() => {
      this.providers = applyOrder(this.providers, ids);
      return this.list();
    });
  }
  async importCatalog(raw) {
    const valid = this.parseProviders(raw);
    const listed = raw?.providers;
    const skipped = Array.isArray(listed) ? listed.length - valid.length : 0;
    return this.change(() => {
      let imported = 0;
      let updated = 0;
      for (const provider of valid) {
        const idx = this.providers.findIndex((p) => p.id === provider.id);
        if (idx >= 0) {
          this.providers[idx] = provider;
          updated++;
        } else {
          this.providers.push(provider);
          imported++;
        }
      }
      return { imported, updated, skipped };
    });
  }
  exportCatalog() {
    return ProviderCatalogSchema.parse({
      schemaVersion: "1.0",
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      providers: this.providers
    });
  }
  async save() {
    const catalog = this.exportCatalog();
    const tmp = `${this.catalogPath}.${process.pid}.tmp`;
    await fs.promises.mkdir(path.dirname(this.catalogPath), { recursive: true });
    await fs.promises.writeFile(tmp, JSON.stringify(catalog, null, 2), "utf8");
    await fs.promises.rename(tmp, this.catalogPath);
  }
}
const HIDDEN_BOUNDS = { x: 0, y: 0, width: 0, height: 0 };
const ERR_ABORTED = -3;
const CONTEXT_MENU_LABELS = {
  it: {
    cut: "Taglia",
    copy: "Copia",
    paste: "Incolla",
    selectAll: "Seleziona tutto"
  },
  en: {
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    selectAll: "Select All"
  }
};
class ViewManager {
  currentView = null;
  currentProvider = null;
  hostBounds = null;
  visible = true;
  /** Why the page on screen did not load, until the next load. */
  failure = null;
  mainWindow;
  settingsManager;
  /** App shortcuts that must work with the focus inside the provider page. */
  onBeforeInput;
  constructor(mainWindow2, settingsManager2, onBeforeInput) {
    this.mainWindow = mainWindow2;
    this.settingsManager = settingsManager2;
    this.onBeforeInput = onBeforeInput;
    this.mainWindow.on("resize", () => this.applyBounds());
    this.mainWindow.on("closed", () => {
      this.currentView = null;
      this.currentProvider = null;
      this.hostBounds = null;
    });
  }
  openProvider(provider) {
    if (this.currentProvider && this.currentProvider.id === provider.id && this.currentView) {
      this.broadcastState();
      return;
    }
    this.detachCurrentView();
    this.currentProvider = provider;
    this.failure = null;
    const partitionSession = electron.session.fromPartition(provider.partition);
    this.applySessionPolicies(partitionSession, provider);
    const view = new electron.WebContentsView({
      webPreferences: {
        session: partitionSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: true
      }
    });
    this.attachWebContentsListeners(view);
    if (provider.userAgentMode === "custom" && provider.customUserAgent) {
      view.webContents.setUserAgent(provider.customUserAgent);
    }
    view.webContents.setZoomFactor(this.settingsManager.get().zoomFactor);
    this.currentView = view;
    this.mainWindow.contentView.addChildView(view);
    this.applyBounds();
    void view.webContents.loadURL(provider.startUrl);
  }
  /**
   * The catalog changed: the provider on screen takes its new details. Its page
   * opens again when the person gave it another address, when it had not loaded,
   * or when its session changed; otherwise it stays, with what is written in it.
   */
  follow(providers, byPerson) {
    const before = this.currentProvider;
    const provider = providers.find((item) => item.id === before?.id);
    if (!before || !provider || !this.currentView) return;
    const newAddress = provider.startUrl !== before.startUrl && (byPerson || this.failure);
    if (newAddress || provider.partition !== before.partition) {
      this.detachCurrentView();
      this.openProvider(provider);
      return;
    }
    this.currentProvider = provider;
    this.applySessionPolicies(electron.session.fromPartition(provider.partition), provider);
  }
  /** Keyboard focus goes to the provider page (WCAG 2.1.1). */
  focusProvider() {
    if (this.currentView && this.visible) this.currentView.webContents.focus();
  }
  /**
   * F6: moves keyboard focus between Glaia's interface and the provider page,
   * so keyboard users can always leave the native view (WCAG 2.1.2).
   */
  toggleFocus() {
    const wc = this.currentView?.webContents;
    if (wc && this.visible && !wc.isFocused()) wc.focus();
    else this.mainWindow.webContents.focus();
  }
  setHostBounds(bounds) {
    if (!Object.values(bounds).every(Number.isFinite)) return;
    this.hostBounds = bounds;
    this.applyBounds();
  }
  setVisible(visible) {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible && this.currentView?.webContents.isFocused()) this.mainWindow.webContents.focus();
    this.applyBounds();
  }
  closeCurrentProvider() {
    this.detachCurrentView();
    this.currentProvider = null;
    this.broadcastState();
  }
  reload() {
    if (!this.currentView) return;
    this.currentView.webContents.reload();
  }
  hardReload() {
    if (!this.currentView) return;
    this.currentView.webContents.reloadIgnoringCache();
  }
  navigateBack() {
    if (!this.currentView) return;
    const wc = this.currentView.webContents;
    if (wc.canGoBack()) wc.goBack();
  }
  navigateForward() {
    if (!this.currentView) return;
    const wc = this.currentView.webContents;
    if (wc.canGoForward()) wc.goForward();
  }
  goHome() {
    if (!this.currentView || !this.currentProvider) return;
    const target = this.currentProvider.homeUrl ?? this.currentProvider.startUrl;
    void this.currentView.webContents.loadURL(target);
  }
  openExternal() {
    if (!this.currentView) return;
    const url = this.currentView.webContents.getURL() || this.currentProvider?.startUrl;
    if (url && url.startsWith("https://")) {
      void electron.shell.openExternal(url);
    }
  }
  async resetSession(provider) {
    const isActive = this.currentProvider !== null && this.currentProvider.id === provider.id;
    if (isActive) {
      this.detachCurrentView();
    }
    const partitionSession = electron.session.fromPartition(provider.partition);
    await partitionSession.clearStorageData({
      storages: [
        "cookies",
        "filesystem",
        "indexdb",
        "localstorage",
        "shadercache",
        "serviceworkers",
        "cachestorage"
      ]
    });
    await partitionSession.clearCache();
    await partitionSession.clearAuthCache();
    if (isActive) {
      this.openProvider(provider);
    }
  }
  getCurrentState() {
    if (!this.currentView || !this.currentProvider) return null;
    return this.computeState();
  }
  detachCurrentView() {
    if (!this.currentView) return;
    try {
      this.mainWindow.contentView.removeChildView(this.currentView);
    } catch {
    }
    try {
      this.currentView.webContents.removeAllListeners();
      if (!this.currentView.webContents.isDestroyed()) {
        this.currentView.webContents.close();
      }
    } catch {
    }
    this.currentView = null;
  }
  attachWebContentsListeners(view) {
    const wc = view.webContents;
    wc.on("before-input-event", this.onBeforeInput);
    wc.setWindowOpenHandler((details) => {
      const url = details.url;
      const provider = this.currentProvider;
      if (!provider) return { action: "deny" };
      const isExternalAllowed = this.matchesExternal(url, provider);
      if (isExternalAllowed || !provider.allowPopups) {
        if (url.startsWith("https://")) {
          void electron.shell.openExternal(url);
        }
        return { action: "deny" };
      }
      return { action: "deny" };
    });
    wc.on("will-navigate", (event, url) => {
      try {
        const parsed = new URL(url);
        const provider = this.currentProvider;
        if (!provider) return event.preventDefault();
        if (this.matchesExternal(url, provider)) {
          event.preventDefault();
          if (url.startsWith("https://")) void electron.shell.openExternal(url);
          return;
        }
        if (provider.allowedHosts && provider.allowedHosts.length > 0) {
          const allowed = provider.allowedHosts.some(
            (host) => parsed.hostname === host || parsed.hostname.endsWith("." + host)
          );
          if (!allowed) {
            event.preventDefault();
          }
        }
      } catch {
        event.preventDefault();
      }
    });
    wc.on("context-menu", (_event, params) => {
      const labels = CONTEXT_MENU_LABELS[this.settingsManager.get().locale] ?? CONTEXT_MENU_LABELS.it;
      const { editFlags, isEditable } = params;
      const template = [];
      if (editFlags.canCut && isEditable) {
        template.push({ label: labels.cut, role: "cut" });
      }
      if (editFlags.canCopy) {
        template.push({ label: labels.copy, role: "copy" });
      }
      if (editFlags.canPaste && isEditable) {
        template.push({ label: labels.paste, role: "paste" });
      }
      if (editFlags.canSelectAll) {
        template.push({ label: labels.selectAll, role: "selectAll" });
      }
      if (template.length === 0) return;
      electron.Menu.buildFromTemplate(template).popup({ window: this.mainWindow });
    });
    wc.on("did-finish-load", () => wc.setZoomFactor(this.settingsManager.get().zoomFactor));
    wc.on("did-start-loading", () => this.broadcastState());
    wc.on("did-stop-loading", () => this.broadcastState());
    wc.on("did-navigate", () => this.broadcastState());
    wc.on("did-navigate-in-page", () => this.broadcastState());
    wc.on("did-fail-load", (_event, errorCode, errorDescription, _url, isMainFrame) => {
      if (!isMainFrame) return;
      if (errorCode === ERR_ABORTED) return;
      this.failure = { code: String(errorCode), message: errorDescription };
      this.broadcastState();
    });
    wc.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) this.failure = null;
    });
  }
  applySessionPolicies(s, provider) {
    s.setPermissionRequestHandler((_webContents, permission, callback) => {
      const granted = this.evaluatePermission(permission, provider);
      callback(granted);
    });
    s.setPermissionCheckHandler((_webContents, permission) => {
      return this.evaluatePermission(permission, provider);
    });
  }
  evaluatePermission(permission, provider) {
    switch (permission) {
      case "clipboard-read":
        return provider.allowClipboardRead;
      case "clipboard-write":
      case "clipboard-sanitized-write":
        return provider.allowClipboardWrite;
      case "notifications":
        return provider.allowNotifications;
      default:
        return false;
    }
  }
  matchesExternal(url, provider) {
    if (!provider.externalUrlPatterns || provider.externalUrlPatterns.length === 0) {
      return false;
    }
    return provider.externalUrlPatterns.some(
      (pattern) => url.startsWith(pattern.replace("*", ""))
    );
  }
  applyBounds() {
    if (!this.currentView) return;
    if (!this.visible) {
      this.currentView.setBounds(HIDDEN_BOUNDS);
      return;
    }
    if (!this.hostBounds) {
      this.currentView.setBounds(HIDDEN_BOUNDS);
      return;
    }
    const factor = this.mainWindow.webContents.getZoomFactor();
    const content = this.mainWindow.getContentBounds();
    const b = this.hostBounds;
    const x = Math.min(content.width, Math.max(0, Math.round(b.x * factor)));
    const y = Math.min(content.height, Math.max(0, Math.round(b.y * factor)));
    this.currentView.setBounds({
      x,
      y,
      width: Math.max(0, Math.min(content.width - x, Math.round((b.x + b.width) * factor) - x)),
      height: Math.max(0, Math.min(content.height - y, Math.round((b.y + b.height) * factor) - y))
    });
  }
  refreshZoom() {
    this.currentView?.webContents.setZoomFactor(this.settingsManager.get().zoomFactor);
    this.applyBounds();
  }
  computeState() {
    const wc = this.currentView.webContents;
    const provider = this.currentProvider;
    return {
      providerId: provider.id,
      canGoBack: wc.canGoBack(),
      canGoForward: wc.canGoForward(),
      isLoading: wc.isLoading(),
      currentUrl: wc.getURL() || null,
      lastErrorCode: this.failure?.code ?? null,
      lastErrorMessage: this.failure?.message ?? null
    };
  }
  broadcastState() {
    if (!this.currentView || !this.currentProvider) {
      this.mainWindow.webContents.send(IpcChannels.ProviderViewState, null);
      return;
    }
    this.mainWindow.webContents.send(IpcChannels.ProviderViewState, this.computeState());
  }
  refreshLayout() {
    this.applyBounds();
  }
}
function isPrimaryKeyDown(input) {
  return input.type === "keyDown" && (input.control || input.meta) && !input.alt && !input.shift;
}
function isQuickSwitcherInput(input) {
  return isPrimaryKeyDown(input) && input.key.toLowerCase() === "k";
}
function providerShortcutIndex(input) {
  if (!isPrimaryKeyDown(input)) return null;
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(input.code);
  return match ? Number(match[1]) - 1 : null;
}
function getGlaiaDocumentsDir() {
  return path.join(electron.app.getPath("documents"), "Glaia");
}
function getSettingsPath() {
  return path.join(getGlaiaDocumentsDir(), "settings.json");
}
function getProviderCatalogPath() {
  return path.join(getGlaiaDocumentsDir(), "providers.catalog.json");
}
function getLogPath() {
  return path.join(getGlaiaDocumentsDir(), "logs", "glaia.log");
}
function getDonationAppealPath() {
  return path.join(getGlaiaDocumentsDir(), "donation-appeal.json");
}
function getUpdateReminderPath() {
  return path.join(getGlaiaDocumentsDir(), "update-reminder.json");
}
const DEFAULT_SETTINGS = AppSettingsSchema.parse({
  schemaVersion: "1.0"
});
class SettingsManager {
  queue = Promise.resolve();
  settingsPath;
  currentSettings = DEFAULT_SETTINGS;
  constructor(settingsPath) {
    this.settingsPath = settingsPath ?? getSettingsPath();
  }
  async load() {
    try {
      const data = await fs.promises.readFile(this.settingsPath, "utf8");
      const parsed = JSON.parse(data);
      const normalized = this.migrate(parsed);
      const result = AppSettingsSchema.safeParse(normalized);
      if (result.success) {
        this.currentSettings = result.data;
      } else {
        console.warn(
          "[settings] invalid settings file, using defaults",
          result.error.flatten()
        );
        this.currentSettings = DEFAULT_SETTINGS;
        await this.save();
      }
    } catch (e) {
      const err = e;
      if (err.code !== "ENOENT") {
        console.error("[settings] failed to read settings", err);
      }
      const migrated = await this.tryLoadLegacySettings();
      if (migrated) return;
      this.currentSettings = DEFAULT_SETTINGS;
      await this.save();
    }
  }
  async tryLoadLegacySettings() {
    const legacyPath = path.join(electron.app.getPath("userData"), "settings.json");
    if (legacyPath === this.settingsPath) return false;
    try {
      const data = await fs.promises.readFile(legacyPath, "utf8");
      const parsed = JSON.parse(data);
      const normalized = this.migrate(parsed);
      const result = AppSettingsSchema.safeParse(normalized);
      if (!result.success) return false;
      this.currentSettings = result.data;
      await this.save();
      return true;
    } catch {
      return false;
    }
  }
  migrate(raw) {
    if (!raw || typeof raw !== "object") return raw;
    const obj = { ...raw };
    if ("lastSelectedProviderId" in obj && !("selectedProviderId" in obj)) {
      obj.selectedProviderId = obj.lastSelectedProviderId;
      delete obj.lastSelectedProviderId;
    }
    obj.schemaVersion = "1.0";
    return obj;
  }
  get() {
    return this.currentSettings;
  }
  async update(patch) {
    const merged = { ...this.currentSettings, ...patch };
    const result = AppSettingsSchema.safeParse(merged);
    if (!result.success) {
      throw new Error(`Invalid settings patch: ${result.error.message}`);
    }
    this.currentSettings = result.data;
    return this.enqueue(
      () => withFileLock(`${this.settingsPath}.lock`, async () => {
        const assistantAccess = patch.assistantAccess ?? await this.savedAccess();
        this.currentSettings = { ...this.currentSettings, assistantAccess };
        await this.save();
        return this.currentSettings;
      })
    );
  }
  /** Takes from disk what another open copy of Glaia lets assistants do; true when it changed. */
  refreshAccess() {
    return this.enqueue(async () => {
      const assistantAccess = await this.savedAccess();
      if (assistantAccess === this.currentSettings.assistantAccess) return false;
      this.currentSettings = { ...this.currentSettings, assistantAccess };
      return true;
    });
  }
  async savedAccess() {
    try {
      return AppSettingsSchema.parse(JSON.parse(await fs.promises.readFile(this.settingsPath, "utf8"))).assistantAccess;
    } catch {
      return this.currentSettings.assistantAccess;
    }
  }
  enqueue(work) {
    const run = this.queue.then(work);
    this.queue = run.catch(() => {
    });
    return run;
  }
  async save() {
    const tmp = `${this.settingsPath}.${process.pid}.tmp`;
    await fs.promises.mkdir(path.dirname(this.settingsPath), { recursive: true });
    await fs.promises.writeFile(
      tmp,
      JSON.stringify(this.currentSettings, null, 2),
      "utf8"
    );
    await fs.promises.rename(tmp, this.settingsPath);
  }
}
const SERVER_FILE = "glaia-mcp.cjs";
async function installAssistantServer(options) {
  const folder = path.join(options.userDataDir, "mcp");
  const target = path.join(folder, SERVER_FILE);
  const source = await fs.promises.readFile(options.source);
  const current = await fs.promises.readFile(target).catch(() => null);
  if (current?.equals(source)) return target;
  await fs.promises.mkdir(folder, { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.promises.writeFile(temp, source);
  await fs.promises.rename(temp, target);
  return target;
}
const APPIMAGE_ARGUMENTS = ["--no-sandbox"];
function ownAppImage({ env, execPath }) {
  if (!env["APPDIR"]) return void 0;
  let folder = env["APPDIR"];
  try {
    folder = fs.realpathSync(folder);
  } catch {
  }
  return execPath.startsWith(`${folder}/`) ? env["APPIMAGE"] : void 0;
}
async function assistantLaunch(options) {
  return {
    command: options.appImage ?? options.execPath,
    args: [await installAssistantServer(options), ...options.appImage ? APPIMAGE_ARGUMENTS : []],
    env: { ELECTRON_RUN_AS_NODE: "1", GLAIA_DATA_DIR: options.dataDir },
    platform: process.platform
  };
}
const OPEN_REQUEST_FILE = "open-request.json";
const OpenRequestSchema = zod.z.object({ providerId: zod.z.string().min(1).max(64) });
async function takeOpenRequest(dataDir) {
  const file = path.join(dataDir, OPEN_REQUEST_FILE);
  try {
    const raw = await fs.promises.readFile(file, "utf8");
    await fs.promises.rm(file);
    return OpenRequestSchema.parse(JSON.parse(raw)).providerId;
  } catch {
    return null;
  }
}
function watchDataFolder({ catalog, settings }, on) {
  fs.watch(path.dirname(catalog), (_event, name) => {
    if (name === path.basename(catalog)) on.catalog();
    else if (name === path.basename(settings)) on.settings();
    else if (name === OPEN_REQUEST_FILE) on.openRequest();
  }).on("error", on.error);
}
class JsonStateStore {
  constructor(filePath, normalize, defaults) {
    this.filePath = filePath;
    this.normalize = normalize;
    this.defaults = defaults;
    this.state = defaults();
  }
  state;
  queue = Promise.resolve();
  async load() {
    try {
      this.state = this.normalize(JSON.parse(await fs.promises.readFile(this.filePath, "utf8")));
    } catch {
      this.state = this.defaults();
    }
  }
  get() {
    return this.state;
  }
  async update(change) {
    this.state = change(this.state);
    const snapshot = this.state;
    this.queue = this.queue.catch(() => {
    }).then(() => this.write(snapshot));
    await this.queue;
    return snapshot;
  }
  async write(state) {
    const tmp = `${this.filePath}.tmp`;
    await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.promises.writeFile(tmp, JSON.stringify(state, null, 2), "utf8");
    await fs.promises.rename(tmp, this.filePath);
  }
}
const DONATION_URL = "https://www.paypal.com/paypalme/lorenzodemarco92";
const DONATION_CURRENCY = "EUR";
const UPCOMING_FEATURE = "secondAccount";
function monthKey(date) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}
function previousMonthKey(date) {
  return monthKey(new Date(date.getFullYear(), date.getMonth() - 1, 1));
}
function defaultAppealState() {
  return DonationAppealStateSchema.parse({ schemaVersion: "1.0" });
}
function normalizeAppealState(raw) {
  const result = DonationAppealStateSchema.safeParse(raw);
  return result.success ? result.data : defaultAppealState();
}
function decideAppeal(lastMonth, now) {
  const current = monthKey(now);
  if (lastMonth === null) return { show: false, record: current };
  if (current > lastMonth) return { show: true, record: current };
  return { show: false, record: null };
}
function countProviderOpen(state, now) {
  const current = monthKey(now);
  const next = { ...state };
  if (next.openedMonth !== current) {
    if (next.openedMonth !== null && next.openedMonth < current) {
      next.previousMonth = next.openedMonth;
      next.openedPreviousMonth = next.openedThisMonth;
    }
    next.openedMonth = current;
    next.openedThisMonth = 0;
  }
  next.openedThisMonth += 1;
  next.openedTotal += 1;
  return next;
}
function openedInPreviousMonth(state, now) {
  const previous = previousMonthKey(now);
  if (state.openedMonth === previous) return state.openedThisMonth;
  if (state.previousMonth === previous) return state.openedPreviousMonth;
  return 0;
}
function answerAppeal(state, now, providers) {
  const { show, record } = decideAppeal(state.lastMonth, now);
  const info = {
    show,
    openedLastMonth: openedInPreviousMonth(state, now),
    openedTotal: state.openedTotal,
    providers,
    upcoming: UPCOMING_FEATURE
  };
  return { info, next: record ? { ...state, lastMonth: record } : null };
}
function donationUrl(amount) {
  if (amount === void 0 || amount === null) return DONATION_URL;
  if (!DONATION_AMOUNTS.includes(amount)) return null;
  return `${DONATION_URL}/${String(amount)}${DONATION_CURRENCY}`;
}
function appealNow(env = process.env) {
  const override = env["GLAIA_E2E_NOW"];
  if (override && env["GLAIA_TEST_DIR"]) {
    const parsed = new Date(override);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return /* @__PURE__ */ new Date();
}
const UPDATE_INTERVAL_MONTHS = 6;
const RELEASES_URL = "https://github.com/LorenzoElSalserito/Glaia/releases";
function addMonths(date, months) {
  const target = new Date(date.getTime());
  const day = target.getDate();
  target.setDate(1);
  target.setMonth(target.getMonth() + months);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}
function defaultUpdateState() {
  return UpdateReminderStateSchema.parse({ schemaVersion: "1.0" });
}
function normalizeUpdateState(raw) {
  const result = UpdateReminderStateSchema.safeParse(raw);
  return result.success ? result.data : defaultUpdateState();
}
function decideUpdateReminder(builtAt, lastShownAt, now) {
  if (Number.isNaN(builtAt.getTime())) return { show: false, record: null };
  if (now < addMonths(builtAt, UPDATE_INTERVAL_MONTHS)) return { show: false, record: null };
  if (lastShownAt) {
    const last = new Date(lastShownAt);
    if (last > now || now < addMonths(last, UPDATE_INTERVAL_MONTHS)) {
      return { show: false, record: null };
    }
  }
  return { show: true, record: now.toISOString() };
}
function updateChannel(platform, env, isPackaged) {
  if (!isPackaged) return "other";
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "macos";
  if (platform === "linux") return env["APPIMAGE"] ? "appimage" : "linux-package";
  return "other";
}
const LOG_IPC_CHANNEL = "glaia:log";
const LEVEL_RANK = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};
function colorFor(level) {
  switch (level) {
    case "debug":
      return "\x1B[90m";
    case "info":
      return "\x1B[36m";
    case "warn":
      return "\x1B[33m";
    case "error":
      return "\x1B[31m";
  }
}
const RESET = "\x1B[0m";
const BOLD = "\x1B[1m";
function formatRecord(record, useColor) {
  const time = record.ts.slice(11, 23);
  const lvl = record.level.toUpperCase().padEnd(5);
  const scope = `[${record.scope}]`;
  if (!useColor) {
    return `${time} ${lvl} ${scope} ${record.message}`;
  }
  const color = colorFor(record.level);
  return `${BOLD}${time}${RESET} ${color}${lvl}${RESET} ${BOLD}${scope}${RESET} ${record.message}`;
}
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function shouldEmit(level, threshold) {
  return LEVEL_RANK[level] >= LEVEL_RANK[threshold];
}
const ENV_LEVEL = process.env["GLAIA_LOG_LEVEL"] ?? "debug";
const USE_COLOR = process.stdout.isTTY === true;
const MAX_SNAPSHOT_BYTES = 12e3;
let logFilePath = null;
function stringify(data, useColor = USE_COLOR) {
  if (data === void 0) return "";
  if (typeof data === "string") return data;
  return util.inspect(data, { depth: 5, colors: useColor, breakLength: 120 });
}
function writeFileLine(line) {
  if (!logFilePath) return;
  try {
    fs.appendFileSync(logFilePath, line + "\n", "utf8");
  } catch {
  }
}
function emit(record) {
  if (!shouldEmit(record.level, ENV_LEVEL)) return;
  const line = formatRecord(record, USE_COLOR);
  const fileLine = formatRecord(record, false);
  const stream = record.level === "error" || record.level === "warn" ? process.stderr : process.stdout;
  stream.write(line + "\n");
  writeFileLine(fileLine);
  if (record.data !== void 0) {
    const data = "  " + stringify(record.data);
    const fileData = "  " + stringify(record.data, false);
    stream.write(data + "\n");
    writeFileLine(fileData);
  }
}
function configureFileLogging(filePath) {
  logFilePath = filePath;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileLine(`--- Glaia log started ${nowIso()} ---`);
  } catch {
    logFilePath = null;
  }
}
function getLogFilePath() {
  return logFilePath;
}
function readLogSnapshot() {
  if (!logFilePath) return "";
  try {
    const content = fs.readFileSync(logFilePath, "utf8");
    if (content.length <= MAX_SNAPSHOT_BYTES) return content;
    return content.slice(content.length - MAX_SNAPSHOT_BYTES);
  } catch {
    return "";
  }
}
function createLogger(scope) {
  const log2 = (level) => (message, data) => {
    const record = { level, scope, message, ts: nowIso() };
    if (data !== void 0) record.data = data;
    emit(record);
  };
  return {
    debug: log2("debug"),
    info: log2("info"),
    warn: log2("warn"),
    error: log2("error"),
    child: (sub) => createLogger(`${scope}:${sub}`),
    ingest: (record) => emit(record)
  };
}
const rootLogger = createLogger("glaia");
const log = rootLogger.child("main");
const registry = new ProviderRegistry(
  getProviderCatalogPath(),
  path.join(electron.app.getPath("userData"), "providers.catalog.json")
);
const settingsManager = new SettingsManager();
const donationStore = new JsonStateStore(getDonationAppealPath(), normalizeAppealState, defaultAppealState);
const updateStore = new JsonStateStore(getUpdateReminderPath(), normalizeUpdateState, defaultUpdateState);
let donationAppealShown = false;
let mainWindow = null;
let splashWindow = null;
let viewManager = null;
const isDev = !electron.app.isPackaged;
const appVersion = packageJson.version;
const mainMessages = {
  it: {
    exportTitle: "Esporta catalogo provider",
    importTitle: "Importa catalogo provider",
    invalidCatalog: "File catalogo non valido",
    bugMailBody: "Descrivi qui il problema riscontrato, i passaggi per riprodurlo e cosa ti aspettavi succedesse.",
    bugMailLogUnavailable: "Log non disponibile.",
    menuEdit: "Modifica",
    menuUndo: "Annulla",
    menuRedo: "Ripeti",
    menuCut: "Taglia",
    menuCopy: "Copia",
    menuPaste: "Incolla",
    menuSelectAll: "Seleziona tutto",
    menuSwitchFocus: "Passa tra interfaccia e provider",
    menuQuickSwitcher: "Passa a un provider…"
  },
  en: {
    exportTitle: "Export provider catalog",
    importTitle: "Import provider catalog",
    invalidCatalog: "Invalid catalog file",
    bugMailBody: "Describe the issue, the steps to reproduce it, and what you expected to happen.",
    bugMailLogUnavailable: "Log unavailable.",
    menuEdit: "Edit",
    menuUndo: "Undo",
    menuRedo: "Redo",
    menuCut: "Cut",
    menuCopy: "Copy",
    menuPaste: "Paste",
    menuSelectAll: "Select All",
    menuSwitchFocus: "Switch between interface and provider",
    menuQuickSwitcher: "Go to a provider…"
  }
};
function mainT(key) {
  const locale = settingsManager.get().locale;
  return mainMessages[locale]?.[key] ?? mainMessages.it[key];
}
function getWindowIcon() {
  if (electron.app.isPackaged) {
    return path.join(process.resourcesPath, "assets", "icon.png");
  }
  return path.join(__dirname, "../../build/icon.png");
}
function getSplashIconDataUrl() {
  const iconBuffer = fs.readFileSync(getWindowIcon());
  return `data:image/png;base64,${iconBuffer.toString("base64")}`;
}
function createSplashWindow() {
  const splash = new electron.BrowserWindow({
    width: 420,
    height: 260,
    show: false,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    backgroundColor: "#0c0d10",
    icon: getWindowIcon(),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  splashWindow = splash;
  splash.on("closed", () => {
    if (splashWindow === splash) splashWindow = null;
  });
  const html = `<!doctype html>
<html lang="${settingsManager.get().locale}">
<head>
<meta charset="utf-8">
<style>
html,body{margin:0;width:100%;height:100%;background:#0c0d10;color:#f4f4f5;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{display:grid;place-items:center}
.splash{display:flex;flex-direction:column;align-items:center;gap:18px}
.mark{width:76px;height:76px;border-radius:18px;display:block;object-fit:cover;box-shadow:0 18px 48px rgba(37,99,235,.32)}
.title{font-size:28px;font-weight:750}
.bar{width:180px;height:4px;border-radius:999px;background:#26272e;overflow:hidden}
.bar::before{content:"";display:block;width:40%;height:100%;background:#60a5fa;border-radius:inherit;animation:load 1.1s ease-in-out infinite}
@keyframes load{0%{transform:translateX(-100%)}100%{transform:translateX(280%)}}
@media (prefers-reduced-motion: reduce){.bar::before{animation:none;width:100%}}
</style>
</head>
<body><main class="splash" aria-label="Glaia"><img class="mark" src="${getSplashIconDataUrl()}" alt="Glaia icon" /><div class="title">Glaia</div><div class="bar"></div></main></body>
</html>`;
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).then(() => {
    if (!splash.isDestroyed()) splash.show();
  }).catch((err) => log.warn("splash load failed", { error: String(err) }));
}
function closeSplashWindow() {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  splashWindow.close();
  splashWindow = null;
}
function buildBugReportMailto() {
  const logPath = getLogFilePath();
  const logText = readLogSnapshot();
  const logSection = logText || mainT("bugMailLogUnavailable");
  const body = [
    mainT("bugMailBody"),
    "",
    "---",
    `Glaia version: ${appVersion}`,
    `Platform: ${process.platform} ${process.arch}`,
    `Electron: ${process.versions.electron}`,
    logPath ? `Log file: ${logPath}` : "Log file: unavailable",
    "---",
    "",
    logSection
  ].join("\n");
  const params = new URLSearchParams({
    subject: "[GLAIA BUG]",
    body
  });
  return `mailto:commercial.lorenzodm@gmail.com?${params.toString()}`;
}
function buildApplicationMenu() {
  const editSubmenu = [
    { label: mainT("menuUndo"), role: "undo" },
    { label: mainT("menuRedo"), role: "redo" },
    { type: "separator" },
    { label: mainT("menuCut"), role: "cut" },
    { label: mainT("menuCopy"), role: "copy" },
    { label: mainT("menuPaste"), role: "paste" },
    { type: "separator" },
    { label: mainT("menuSelectAll"), role: "selectAll" }
  ];
  const template = [
    ...process.platform === "darwin" ? [{ role: "appMenu" }] : [],
    { role: "fileMenu" },
    { label: mainT("menuEdit"), submenu: editSubmenu },
    { role: "viewMenu" },
    { role: "windowMenu" }
  ];
  const view = template.find((item) => item.role === "viewMenu");
  view.submenu = [
    { role: "reload" },
    { role: "forceReload" },
    { role: "toggleDevTools" },
    { type: "separator" },
    { label: "Zoom 100%", accelerator: "CommandOrControl+0", click: () => {
      void updateSettings({ zoomFactor: 1 });
    } },
    { label: "Zoom +", accelerator: "CommandOrControl+Plus", click: () => {
      void stepZoom(1);
    } },
    // Ctrl+= zooms in without Shift on US-style layouts.
    { label: "Zoom +", accelerator: "CommandOrControl+=", visible: false, acceleratorWorksWhenHidden: true, click: () => {
      void stepZoom(1);
    } },
    { label: "Zoom −", accelerator: "CommandOrControl+-", click: () => {
      void stepZoom(-1);
    } },
    { type: "separator" },
    { label: mainT("menuSwitchFocus"), accelerator: "F6", click: () => viewManager?.toggleFocus() },
    // The key itself is handled in before-input-event (createMainWindow); the
    // menu only shows it.
    { label: mainT("menuQuickSwitcher"), accelerator: "CommandOrControl+K", registerAccelerator: false, click: () => toggleQuickSwitcher() },
    { type: "separator" },
    { role: "togglefullscreen" }
  ];
  electron.Menu.setApplicationMenu(electron.Menu.buildFromTemplate(template));
}
function toggleQuickSwitcher() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.focus();
  mainWindow.webContents.send(IpcChannels.QuickSwitcherToggle);
}
async function stepZoom(direction) {
  const index = GUI_ZOOM_FACTORS.indexOf(settingsManager.get().zoomFactor);
  const next = GUI_ZOOM_FACTORS[Math.max(0, Math.min(GUI_ZOOM_FACTORS.length - 1, index + direction))];
  await updateSettings({ zoomFactor: next });
}
async function updateSettings(patch) {
  const updated = await settingsManager.update(patch);
  mainWindow?.webContents.setZoomFactor(updated.zoomFactor);
  viewManager?.refreshZoom();
  mainWindow?.webContents.send(IpcChannels.SettingsChanged, updated);
  return updated;
}
function attachWebContentsLogging(wc, scope) {
  const wcLog = createLogger(scope);
  wc.on("console-message", (_event, level, message, line, sourceId) => {
    const mapping = {
      0: "debug",
      1: "info",
      2: "warn",
      3: "error"
    };
    const lvl = mapping[level] ?? "info";
    wcLog[lvl](`console: ${message}`, { line, source: sourceId });
  });
  wc.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    wcLog.error(`load failed (${errorCode})`, { errorDescription, url: validatedURL });
  });
  wc.on("render-process-gone", (_event, details) => {
    wcLog.error("render process gone", details);
  });
  wc.on("unresponsive", () => wcLog.warn("renderer unresponsive"));
  wc.on("responsive", () => wcLog.info("renderer responsive again"));
  wc.on("preload-error", (_event, preloadPath, error) => {
    wcLog.error("preload error", { preloadPath, error: String(error) });
  });
  wc.on("did-finish-load", () => wcLog.debug("did-finish-load"));
}
async function createWindow() {
  log.info("creating main window", {
    dev: isDev,
    rendererUrl: process.env["ELECTRON_RENDERER_URL"] ?? "(file)"
  });
  const window = new electron.BrowserWindow({
    width: Math.min(1280, electron.screen.getPrimaryDisplay().workArea.width),
    height: Math.min(820, electron.screen.getPrimaryDisplay().workArea.height),
    minWidth: 720,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#1e1e1e",
    icon: getWindowIcon(),
    webPreferences: {
      zoomFactor: settingsManager.get().zoomFactor,
      preload: path.join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false
    }
  });
  mainWindow = window;
  const onShortcut = (event, input) => {
    if (isQuickSwitcherInput(input)) {
      event.preventDefault();
      toggleQuickSwitcher();
      return;
    }
    const index = providerShortcutIndex(input);
    if (index === null) return;
    event.preventDefault();
    window.webContents.send(IpcChannels.ProviderShortcut, index);
  };
  window.webContents.on("before-input-event", onShortcut);
  viewManager = new ViewManager(window, settingsManager, onShortcut);
  const fitMonitor = () => {
    if (window.isDestroyed() || window.isFullScreen() || window.isMaximized()) return;
    const bounds = window.getBounds();
    const area = electron.screen.getDisplayMatching(bounds).workArea;
    const width = Math.min(bounds.width, area.width);
    const height = Math.min(bounds.height, area.height);
    window.setBounds({
      width,
      height,
      x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))
    });
  };
  electron.screen.on("display-metrics-changed", fitMonitor);
  electron.screen.on("display-removed", fitMonitor);
  window.on("closed", () => {
    electron.screen.removeListener("display-metrics-changed", fitMonitor);
    electron.screen.removeListener("display-removed", fitMonitor);
  });
  window.webContents.on("did-finish-load", () => {
    window.webContents.setZoomFactor(settingsManager.get().zoomFactor);
  });
  attachWebContentsLogging(window.webContents, "shell");
  window.on("closed", () => {
    log.info("main window closed");
    if (mainWindow === window) {
      mainWindow = null;
      viewManager = null;
    }
  });
  window.webContents.setWindowOpenHandler((details) => {
    log.info("shell window-open denied", { url: details.url });
    if (details.url.startsWith("https://")) {
      void electron.shell.openExternal(details.url);
    }
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    const allowedDev = process.env["ELECTRON_RENDERER_URL"];
    if (allowedDev && url.startsWith(allowedDev)) return;
    if (url.startsWith("file://")) return;
    log.warn("shell navigation blocked", { url });
    event.preventDefault();
  });
  let revealed = false;
  const reveal = () => {
    if (revealed || window.isDestroyed()) return;
    revealed = true;
    log.info("shell shown");
    window.show();
    closeSplashWindow();
    if (isDev && process.env["ELECTRON_RENDERER_URL"]) {
      window.webContents.openDevTools({ mode: "detach" });
    }
    const settings = settingsManager.get();
    if (settings.selectedProviderId) {
      const provider = registry.get(settings.selectedProviderId);
      if (provider && viewManager) {
        log.info("restoring last selected provider", { id: provider.id });
        viewManager.openProvider(provider);
        void recordProviderOpen();
      }
    }
  };
  window.on("ready-to-show", reveal);
  window.webContents.on("did-finish-load", reveal);
  if (isDev && process.env["ELECTRON_RENDERER_URL"]) {
    log.info("loading dev renderer", { url: process.env["ELECTRON_RENDERER_URL"] });
    await window.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    const file = path.join(__dirname, "../renderer/index.html");
    log.info("loading file renderer", { file });
    await window.loadFile(file);
  }
}
async function recordProviderOpen() {
  try {
    await donationStore.update((state) => countProviderOpen(state, appealNow()));
  } catch (error) {
    log.warn("donation appeal counter not saved", { error: String(error) });
  }
}
const assistantServerOptions = () => ({
  source: path.join(__dirname, "mcp", "glaia-mcp.cjs"),
  userDataDir: electron.app.getPath("userData"),
  dataDir: getGlaiaDocumentsDir(),
  execPath: process.execPath,
  appImage: ownAppImage(process)
});
async function showRequestedProvider() {
  const providerId = await takeOpenRequest(getGlaiaDocumentsDir());
  await settingsManager.refreshAccess();
  if (!providerId || settingsManager.get().assistantAccess !== "write" || !registry.get(providerId)) return;
  log.info("provider shown for an assistant", { id: providerId });
  if (!mainWindow || mainWindow.isDestroyed()) {
    await updateSettings({ selectedProviderId: providerId });
    await createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send(IpcChannels.ProviderShow, providerId);
}
async function followAssistants() {
  await takeOpenRequest(getGlaiaDocumentsDir());
  const failed = (what) => (error) => log.warn(what, { error: String(error) });
  watchDataFolder({ catalog: getProviderCatalogPath(), settings: getSettingsPath() }, {
    catalog: () => {
      registry.refresh().then((changed) => {
        if (!changed) return;
        viewManager?.follow(registry.list(), false);
        mainWindow?.webContents.send(IpcChannels.ProvidersChanged, registry.list());
      }, failed("catalog not read again"));
    },
    settings: () => {
      settingsManager.refreshAccess().then((changed) => {
        if (changed) mainWindow?.webContents.send(IpcChannels.SettingsChanged, settingsManager.get());
      }, failed("settings not read again"));
    },
    openRequest: () => void showRequestedProvider().catch(failed("provider not shown")),
    error: failed("data folder no longer followed")
  });
  if (settingsManager.get().assistantAccess !== "off") await installAssistantServer(assistantServerOptions());
}
function registerIpcHandlers() {
  electron.ipcMain.handle(IpcChannels.AssistantsLaunch, () => assistantLaunch(assistantServerOptions()));
  electron.ipcMain.handle(IpcChannels.AppGetVersion, () => appVersion);
  electron.ipcMain.handle(IpcChannels.AppUpdateReminder, async () => {
    const { show, record } = donationAppealShown ? { show: false, record: null } : decideUpdateReminder(/* @__PURE__ */ new Date("2026-12-31T08:56:26.451Z"), updateStore.get().lastShownAt, appealNow());
    if (record) {
      try {
        await updateStore.update((state) => ({ ...state, lastShownAt: record }));
      } catch (error) {
        log.warn("update reminder date not saved", { error: String(error) });
      }
    }
    if (show) log.info("showing update reminder", { builtAt: "2026-12-31T08:56:26.451Z" });
    return {
      show,
      version: appVersion,
      builtAt: "2026-12-31T08:56:26.451Z",
      channel: updateChannel(process.platform, { APPIMAGE: ownAppImage(process) }, electron.app.isPackaged)
    };
  });
  electron.ipcMain.handle(IpcChannels.AppOpenReleases, async () => {
    log.info("opening release page");
    await electron.shell.openExternal(RELEASES_URL);
    return true;
  });
  electron.ipcMain.handle(IpcChannels.AppDonationAppeal, async () => {
    const { info, next } = answerAppeal(donationStore.get(), appealNow(), registry.list().length);
    if (next) {
      try {
        await donationStore.update(() => next);
      } catch (error) {
        log.warn("donation appeal month not saved", { error: String(error) });
      }
    }
    if (info.show) {
      donationAppealShown = true;
      log.info("showing monthly donation appeal");
    }
    return info;
  });
  electron.ipcMain.handle(IpcChannels.AppDonate, async (_event, amount) => {
    const url = donationUrl(amount);
    if (!url) throw new Error("amount not allowed");
    log.info("opening donation page", { amount: amount ?? null });
    await electron.shell.openExternal(url);
    return true;
  });
  electron.ipcMain.handle(IpcChannels.AppReportBug, async () => {
    const mailto = buildBugReportMailto();
    log.info("opening bug report mail");
    await electron.shell.openExternal(mailto);
    return true;
  });
  electron.ipcMain.handle(IpcChannels.SettingsGet, () => settingsManager.get());
  electron.ipcMain.handle(
    IpcChannels.SettingsUpdate,
    async (_event, patch) => {
      const partial = AppSettingsSchema.partial().parse(patch ?? {});
      const updated = await updateSettings(partial);
      if (viewManager && mainWindow && Object.prototype.hasOwnProperty.call(partial, "compactSidebar")) {
        viewManager.refreshLayout();
      }
      log.debug("settings updated", partial);
      return updated;
    }
  );
  electron.ipcMain.handle(IpcChannels.ProvidersList, () => registry.list());
  electron.ipcMain.handle(
    IpcChannels.ProvidersCreate,
    async (_event, provider) => {
      const created = await registry.create(provider);
      log.info("provider created", { id: created.id });
      return created;
    }
  );
  electron.ipcMain.handle(
    IpcChannels.ProvidersUpdate,
    async (_event, provider) => {
      const updated = await registry.update(provider);
      viewManager?.follow([updated], true);
      log.info("provider updated", { id: updated.id });
      return updated;
    }
  );
  electron.ipcMain.handle(
    IpcChannels.ProvidersDelete,
    async (_event, providerId) => {
      if (typeof providerId !== "string") {
        throw new Error("providerId must be a string");
      }
      const removed = await registry.delete(providerId);
      const settings = settingsManager.get();
      if (removed && settings.selectedProviderId === providerId) {
        await settingsManager.update({ selectedProviderId: null });
        viewManager?.closeCurrentProvider();
      }
      log.info("provider delete", { id: providerId, removed });
      return removed;
    }
  );
  electron.ipcMain.handle(IpcChannels.ProvidersReorder, async (_event, ids) => {
    const list = await registry.reorder(ids);
    log.info("providers reordered", { count: list.length });
    return list;
  });
  electron.ipcMain.handle(
    IpcChannels.ProvidersResetSession,
    async (_event, providerId) => {
      if (typeof providerId !== "string") {
        throw new Error("providerId must be a string");
      }
      const provider = registry.get(providerId);
      if (!provider || !viewManager) return false;
      log.info("reset session", { id: providerId });
      await viewManager.resetSession(provider);
      return true;
    }
  );
  electron.ipcMain.handle(IpcChannels.ProvidersExport, async () => {
    if (!mainWindow) return false;
    const { filePath, canceled } = await electron.dialog.showSaveDialog(mainWindow, {
      title: mainT("exportTitle"),
      defaultPath: "glaia-providers.json",
      filters: [{ name: "JSON", extensions: ["json"] }]
    });
    if (canceled || !filePath) return false;
    const catalog = registry.exportCatalog();
    await fs.promises.writeFile(filePath, JSON.stringify(catalog, null, 2), "utf8");
    log.info("catalog exported", { filePath });
    return true;
  });
  electron.ipcMain.handle(IpcChannels.ProvidersImport, async () => {
    if (!mainWindow) return null;
    const { filePaths, canceled } = await electron.dialog.showOpenDialog(mainWindow, {
      title: mainT("importTitle"),
      filters: [{ name: "JSON", extensions: ["json"] }],
      properties: ["openFile"]
    });
    const first = filePaths[0];
    if (canceled || !first) return null;
    try {
      const content = await fs.promises.readFile(first, "utf8");
      const parsed = JSON.parse(content);
      const result = await registry.importCatalog(parsed);
      viewManager?.follow(registry.list(), true);
      log.info("catalog imported", { filePath: first, ...result });
      return result;
    } catch (e) {
      log.error("catalog import failed", { error: String(e) });
      throw new Error(mainT("invalidCatalog"));
    }
  });
  electron.ipcMain.handle(
    IpcChannels.ProviderViewOpen,
    async (_event, providerId) => {
      if (typeof providerId !== "string") {
        throw new Error("providerId must be a string");
      }
      const provider = registry.get(providerId);
      if (!provider || !viewManager) return false;
      log.info("open provider view", { id: providerId });
      viewManager.openProvider(provider);
      viewManager.focusProvider();
      await settingsManager.update({ selectedProviderId: providerId });
      void recordProviderOpen();
      return true;
    }
  );
  electron.ipcMain.handle(IpcChannels.ProviderViewClose, async () => {
    log.info("close provider view");
    viewManager?.closeCurrentProvider();
    await settingsManager.update({ selectedProviderId: null });
    return true;
  });
  electron.ipcMain.handle(IpcChannels.ProviderViewReload, () => viewManager?.reload());
  electron.ipcMain.handle(
    IpcChannels.ProviderViewHardReload,
    () => viewManager?.hardReload()
  );
  electron.ipcMain.handle(IpcChannels.ProviderViewBack, () => viewManager?.navigateBack());
  electron.ipcMain.handle(
    IpcChannels.ProviderViewForward,
    () => viewManager?.navigateForward()
  );
  electron.ipcMain.handle(IpcChannels.ProviderViewGoHome, () => viewManager?.goHome());
  electron.ipcMain.handle(
    IpcChannels.ProviderViewOpenExternal,
    () => viewManager?.openExternal()
  );
  electron.ipcMain.handle(
    IpcChannels.ProviderViewSetBounds,
    (_event, bounds) => {
      if (!viewManager || !bounds || typeof bounds !== "object") return;
      const b = bounds;
      if (typeof b.x !== "number" || typeof b.y !== "number" || typeof b.width !== "number" || typeof b.height !== "number") {
        return;
      }
      viewManager.setHostBounds({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height
      });
    }
  );
  electron.ipcMain.handle(
    IpcChannels.ProviderViewSetVisible,
    (_event, visible) => {
      if (!viewManager) return;
      viewManager.setVisible(Boolean(visible));
    }
  );
  electron.ipcMain.on(LOG_IPC_CHANNEL, (_event, raw) => {
    if (!raw || typeof raw !== "object") return;
    const r = raw;
    if (typeof r.level !== "string" || typeof r.scope !== "string" || typeof r.message !== "string" || typeof r.ts !== "string") {
      return;
    }
    rootLogger.ingest(r);
  });
}
function applyGlobalSecurity() {
  electron.session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(permission === "clipboard-sanitized-write");
    }
  );
  electron.session.defaultSession.setPermissionCheckHandler((_webContents, permission) => permission === "clipboard-sanitized-write");
  electron.app.on(
    "certificate-error",
    (event, _webContents, url, error, _certificate, callback) => {
      log.error("certificate error", { url, error });
      event.preventDefault();
      callback(false);
    }
  );
  electron.app.on("web-contents-created", (_event, contents) => {
    contents.on("zoom-changed", (_event2, direction) => {
      void stepZoom(direction === "in" ? 1 : -1).catch((error) => log.error("zoom failed", { error: String(error) }));
    });
    contents.on("will-attach-webview", (e) => {
      log.warn("will-attach-webview blocked");
      e.preventDefault();
    });
  });
}
process.on("uncaughtException", (err) => {
  log.error("uncaughtException", { error: String(err), stack: err.stack });
});
process.on("unhandledRejection", (reason) => {
  log.error("unhandledRejection", { reason: String(reason) });
});
electron.app.whenReady().then(async () => {
  configureFileLogging(getLogPath());
  log.info("app ready", { electron: process.versions.electron });
  createSplashWindow();
  applyGlobalSecurity();
  await registry.load();
  log.info("registry loaded", { count: registry.list().length });
  await settingsManager.load();
  log.info("settings loaded", settingsManager.get());
  await donationStore.load();
  await updateStore.load();
  buildApplicationMenu();
  registerIpcHandlers();
  await followAssistants().catch((error) => log.warn("assistants not followed", { error: String(error) }));
  await createWindow();
  electron.app.on("activate", () => {
    if (electron.BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});
electron.app.on("window-all-closed", () => {
  log.info("all windows closed");
  if (process.platform !== "darwin") {
    electron.app.quit();
  }
});
