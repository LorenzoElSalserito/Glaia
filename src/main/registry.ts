import { dirname } from 'path'
import { promises as fs } from 'fs'
import {
  ProviderManifestSchema,
  ProviderCatalogSchema,
  type ProviderManifest,
  type ProviderManifestInput,
} from '../shared/contracts'
import { withFileLock } from './fileLock'
import { applyOrder } from '../shared/providerOrder'

const DEFAULT_PROVIDERS_INPUT: ProviderManifestInput[] = [
  {
    schemaVersion: '1.0',
    id: 'chatgpt',
    name: 'ChatGPT',
    startUrl: 'https://chatgpt.com/',
    partition: 'persist:provider.chatgpt.default',
  },
  {
    schemaVersion: '1.0',
    id: 'gemini',
    name: 'Gemini',
    startUrl: 'https://gemini.google.com/',
    partition: 'persist:provider.gemini.default',
  },
  {
    schemaVersion: '1.0',
    id: 'microsoft-copilot',
    name: 'Microsoft Copilot',
    startUrl: 'https://copilot.microsoft.com/',
    partition: 'persist:provider.copilot.default',
  },
  {
    schemaVersion: '1.0',
    id: 'claude-ai',
    name: 'Claude AI',
    startUrl: 'https://claude.ai/',
    partition: 'persist:provider.claude.default',
  },
  {
    schemaVersion: '1.0',
    id: 'grok',
    name: 'Grok',
    startUrl: 'https://grok.com/',
    partition: 'persist:provider.grok.default',
  },
  {
    schemaVersion: '1.0',
    id: 'mistral-le-chat',
    name: 'Mistral Le Chat',
    startUrl: 'https://chat.mistral.ai/',
    partition: 'persist:provider.mistral.default',
  },
  {
    schemaVersion: '1.0',
    id: 'deepseek',
    name: 'DeepSeek',
    startUrl: 'https://chat.deepseek.com/',
    partition: 'persist:provider.deepseek.default',
  },
  {
    schemaVersion: '1.0',
    id: 'meta-ai',
    name: 'Meta AI',
    startUrl: 'https://www.meta.ai/',
    partition: 'persist:provider.meta.default',
  },
  {
    schemaVersion: '1.0',
    id: 'alibaba-qwen',
    name: 'Alibaba Qwen',
    startUrl: 'https://chat.qwen.ai/',
    partition: 'persist:provider.qwen.default',
  },
  {
    schemaVersion: '1.0',
    id: 'kimi',
    name: 'Kimi',
    startUrl: 'https://kimi.com/',
    partition: 'persist:provider.kimi.default',
  },
  {
    schemaVersion: '1.0',
    id: '01-ai-wanzhi',
    name: '01.ai Wanzhi',
    startUrl: 'https://www.01.ai/',
    partition: 'persist:provider.wanzhi.default',
  },
  {
    schemaVersion: '1.0',
    id: 'perplexity-ai',
    name: 'Perplexity AI',
    startUrl: 'https://www.perplexity.ai/',
    partition: 'persist:provider.perplexity.default',
  },
  {
    schemaVersion: '1.0',
    id: 'duck-ai',
    name: 'Duck.ai',
    startUrl: 'https://duck.ai/',
    partition: 'persist:provider.duckai.default',
  },
  {
    schemaVersion: '1.0',
    id: 'huggingchat',
    name: 'HuggingChat',
    startUrl: 'https://huggingface.co/chat',
    partition: 'persist:provider.huggingchat.default',
  },
  {
    schemaVersion: '1.0',
    id: 'pi-ai',
    name: 'Pi AI',
    startUrl: 'https://pi.ai/',
    partition: 'persist:provider.pi.default',
  },
  {
    schemaVersion: '1.0',
    id: 'groq',
    name: 'Groq Console',
    startUrl: 'https://console.groq.com/',
    partition: 'persist:provider.groq.default',
  },
  {
    schemaVersion: '1.0',
    id: 'ninja-ai',
    name: 'Ninja AI',
    startUrl: 'https://www.ninjatech.ai/',
    partition: 'persist:provider.ninjaai.default',
  },
  {
    schemaVersion: '1.0',
    id: 'cohere-coral',
    name: 'Cohere Coral',
    startUrl: 'https://cohere.com/',
    partition: 'persist:provider.cohere.default',
  },
]

export const DEFAULT_PROVIDERS: ProviderManifest[] = DEFAULT_PROVIDERS_INPUT.map(
  (input) => ProviderManifestSchema.parse(input)
)

/**
 * The provider catalog on disk. Two processes change it: the app, and the
 * server an AI assistant starts. Every change therefore begins from what is on
 * disk at that moment. No import of Electron: the server runs without it.
 */
export class ProviderRegistry {
  private providers: ProviderManifest[] = []
  /** Whether the catalog was read at least once: only then is there something to change and save. */
  private known = false
  /** How the catalog on disk is kept before a change is saved over it; null when Glaia understands all of it. */
  private aside: typeof fs.rename | null = null
  private queue: Promise<unknown> = Promise.resolve()

  /** `legacyPath`: where the catalog was kept before it moved to Documents. */
  constructor(
    private readonly catalogPath: string,
    private readonly legacyPath?: string
  ) {}

  public async load(): Promise<void> {
    this.known = true
    try {
      const data = await fs.readFile(this.catalogPath, 'utf8')
      const parsed: unknown = JSON.parse(data)
      this.providers = this.parseProviders(parsed)
      const written = this.entriesIn(parsed)
      if (this.providers.length > 0) {
        // The next change saves only the entries Glaia understands.
        if (this.providers.length < written) await this.keepAside(fs.copyFile)
        return
      }
      if (written > 0) await this.keepAside(fs.rename)
      this.providers = [...DEFAULT_PROVIDERS]
      await this.save()
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      if (err.code !== 'ENOENT') {
        console.error('[registry] failed to read catalog', err)
        await this.keepAside(fs.rename)
      }
      const migrated = await this.tryLoadLegacyCatalog()
      if (migrated) return
      this.providers = [...DEFAULT_PROVIDERS]
      await this.save()
    }
  }

  /** Keeps a catalog Glaia cannot use, whole or in part, before a new one takes its place: the person's providers may still be in it. */
  private async keepAside(how: typeof fs.rename): Promise<void> {
    await how(this.catalogPath, `${this.catalogPath}.damaged`).catch((error: unknown) => {
      console.error('[registry] failed to keep the damaged catalog', error)
    })
  }

  private async tryLoadLegacyCatalog(): Promise<boolean> {
    if (!this.legacyPath || this.legacyPath === this.catalogPath) return false
    try {
      const data = await fs.readFile(this.legacyPath, 'utf8')
      const parsed: unknown = JSON.parse(data)
      this.providers = this.parseProviders(parsed)
      if (this.providers.length === 0) return false
      await this.save()
      return true
    } catch {
      return false
    }
  }

  /** How many entries a catalog holds, understood or not. One without a list counts as one. */
  private entriesIn(raw: unknown): number {
    const listed = (raw as { providers?: unknown } | null)?.providers
    return Array.isArray(listed) ? listed.length : 1
  }

  private parseProviders(raw: unknown): ProviderManifest[] {
    if (!raw || typeof raw !== 'object') return []
    const candidate = raw as { providers?: unknown }
    if (!Array.isArray(candidate.providers)) return []

    const valid: ProviderManifest[] = []
    for (const entry of candidate.providers) {
      const result = ProviderManifestSchema.safeParse(entry)
      if (result.success) {
        valid.push(result.data)
      } else {
        const id =
          entry && typeof entry === 'object' && 'id' in entry
            ? String((entry as { id: unknown }).id)
            : '<unknown>'
        console.warn(
          `[registry] skipping invalid provider "${id}":`,
          result.error.flatten()
        )
      }
    }
    return valid
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work)
    this.queue = run.catch(() => {})
    return run
  }

  /** False until a catalog was read: what `list` gives then says nothing about the one on disk. */
  public get isKnown(): boolean {
    return this.known
  }

  /** Takes the catalog from disk again, after the change in progress; true when another process had changed it. */
  public refresh(): Promise<boolean> {
    return this.enqueue(() => this.readAgain())
  }

  private async readAgain(): Promise<boolean> {
    let raw: unknown
    try {
      raw = JSON.parse(await fs.readFile(this.catalogPath, 'utf8'))
    } catch (error) {
      this.aside = (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : fs.rename
      return false
    }
    const providers = this.parseProviders(raw)
    const written = this.entriesIn(raw)
    this.aside = providers.length < written ? fs.copyFile : null
    // Nothing readable in a list that was not empty: a damaged file, so what is known stays.
    if (providers.length === 0 && written > 0) return false
    this.known = true
    if (JSON.stringify(providers) === JSON.stringify(this.providers)) return false
    this.providers = providers
    return true
  }

  /** One change at a time, on the catalog as it is on disk now. When `work` throws, nothing is saved. */
  private change<T>(work: () => T): Promise<T> {
    return this.enqueue(() =>
      withFileLock(`${this.catalogPath}.lock`, async () => {
        await this.readAgain()
        // Saving now would replace the person's catalog with this one change.
        if (!this.known) throw new Error('The catalog of providers cannot be read')
        const result = work()
        if (this.aside) await this.keepAside(this.aside)
        await this.save()
        return result
      })
    )
  }

  public list(): ProviderManifest[] {
    return [...this.providers]
  }

  public get(providerId: string): ProviderManifest | null {
    return this.providers.find((p) => p.id === providerId) ?? null
  }

  public async create(input: unknown): Promise<ProviderManifest> {
    const provider = ProviderManifestSchema.parse(input)
    return this.change(() => {
      if (this.providers.some((p) => p.id === provider.id)) {
        throw new Error(`Provider with id "${provider.id}" already exists`)
      }
      this.providers.push(provider)
      return provider
    })
  }

  public async update(input: unknown): Promise<ProviderManifest> {
    const provider = ProviderManifestSchema.parse(input)
    return this.change(() => {
      const index = this.providers.findIndex((p) => p.id === provider.id)
      if (index < 0) {
        throw new Error(`Provider with id "${provider.id}" not found`)
      }
      this.providers[index] = provider
      return provider
    })
  }

  public async delete(providerId: string): Promise<boolean> {
    return this.change(() => {
      const before = this.providers.length
      this.providers = this.providers.filter((p) => p.id !== providerId)
      return this.providers.length !== before
    })
  }

  /** Saves a new order; `ids` must list every provider exactly once. */
  public async reorder(ids: unknown): Promise<ProviderManifest[]> {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      throw new Error('The new order must be a list of provider ids')
    }
    return this.change(() => {
      this.providers = applyOrder(this.providers, ids)
      return this.list()
    })
  }

  public async importCatalog(raw: unknown): Promise<{
    imported: number
    updated: number
    skipped: number
  }> {
    const valid = this.parseProviders(raw)
    const listed = (raw as { providers?: unknown } | null)?.providers
    const skipped = Array.isArray(listed) ? listed.length - valid.length : 0
    return this.change(() => {
      let imported = 0
      let updated = 0
      for (const provider of valid) {
        const idx = this.providers.findIndex((p) => p.id === provider.id)
        if (idx >= 0) {
          this.providers[idx] = provider
          updated++
        } else {
          this.providers.push(provider)
          imported++
        }
      }
      return { imported, updated, skipped }
    })
  }

  public exportCatalog(): unknown {
    return ProviderCatalogSchema.parse({
      schemaVersion: '1.0',
      exportedAt: new Date().toISOString(),
      providers: this.providers,
    })
  }

  private async save(): Promise<void> {
    const catalog = this.exportCatalog()
    const tmp = `${this.catalogPath}.${process.pid}.tmp`
    await fs.mkdir(dirname(this.catalogPath), { recursive: true })
    await fs.writeFile(tmp, JSON.stringify(catalog, null, 2), 'utf8')
    await fs.rename(tmp, this.catalogPath)
  }
}
