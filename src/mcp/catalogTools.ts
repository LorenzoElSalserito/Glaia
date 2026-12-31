import { promises as fs } from 'fs'
import { join } from 'path'
import { z, ZodError } from 'zod'
import { ProviderRegistry } from '../main/registry'
import { ProviderManifestSchema, type ProviderManifest } from '../shared/contracts/provider'
import { newProvider, slugify } from '../shared/newProvider'
import { OPEN_REQUEST_FILE } from '../shared/openRequest'
import type { AssistantAccess } from './access'
import { ToolError, type McpTool } from './protocol'

/**
 * The tools an assistant gets on Glaia's catalog: names, addresses and order
 * of the providers, nothing else. Pages, conversations, cookies and sessions
 * live in the app's profile, which this server never opens.
 */

const ID = { type: 'string', description: 'Id of the provider, as list_providers gives it.' }
const NAME = { type: 'string', maxLength: 100, description: 'Name shown in the sidebar.' }
const DESCRIPTION = { type: 'string', maxLength: 500, description: 'A short note about the provider.' }

const name = z.string().trim().min(1, 'the name is empty').max(100)
const url = z.string().trim().refine((address) => !carriesSignIn(address), 'an address cannot carry a user name or a password')
const description = z.string().trim().max(500)

const ById = z.object({ id: z.string() }).strict()
const Nothing = z.object({}).strict()
const Add = z.object({ name, url, description: description.optional() }).strict()
const Update = z
  .object({ id: z.string(), name: name.optional(), url: url.optional(), description: description.optional() })
  .strict()
const Reorder = z.object({ ids: z.array(z.string()) }).strict()

const reads = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }

/** What breaks the rules of the catalog is for the assistant to correct. */
function checked<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    if (!(error instanceof ZodError)) throw error
    throw new ToolError(error.issues.map(({ path, message }) => [path.join('.'), message].filter(Boolean).join(': ')).join('; '))
  }
}

function carriesSignIn(address: string): boolean {
  if (!URL.canParse(address)) return false
  const { username, password } = new URL(address)
  return Boolean(username || password)
}

/** An address as an assistant may see it: a user name and password typed in it stay with the person. */
function shown(address: string): string {
  if (!carriesSignIn(address)) return address
  const url = new URL(address)
  url.username = ''
  url.password = ''
  return url.href
}

/**
 * Whether `wanted` stays on the site of `current`: the same host, or one inside
 * it. Never the one above: from there the next change could lead anywhere.
 */
function staysOnSite(wanted: string, current: string): boolean {
  if (!URL.canParse(wanted)) throw new ToolError(`url: not a valid address: ${wanted}`)
  const [to, from] = [new URL(wanted), new URL(current)]
  const site = from.hostname.replace(/^www\./, '')
  return to.port === from.port && (to.hostname === site || to.hostname.endsWith(`.${site}`))
}

/** Whether two names read the same in the sidebar. Without letters from a to z or digits, a name has no slug to compare. */
const sameName = (a: string, b: string) =>
  slugify(a) || slugify(b) ? slugify(a) === slugify(b) : a.trim().toLowerCase() === b.trim().toLowerCase()

const brief = ({ id, name, startUrl }: ProviderManifest) => ({ id, name, url: shown(startUrl) })

const full = (provider: ProviderManifest, position: number) => ({
  ...brief(provider),
  position,
  ...(provider.homeUrl ? { homeUrl: shown(provider.homeUrl) } : {}),
  ...(provider.description ? { description: provider.description } : {}),
  permissions: {
    popups: provider.allowPopups,
    notifications: provider.allowNotifications,
    clipboardRead: provider.allowClipboardRead,
    clipboardWrite: provider.allowClipboardWrite,
  },
})

const text = (value: unknown) => [JSON.stringify(value, null, 2)]

interface CatalogToolsOptions {
  /** How long the open app has to answer a request to show a provider. */
  openTimeoutMs?: number
}

export class CatalogTools {
  private readonly registry: ProviderRegistry
  private readonly openTimeoutMs: number

  constructor(
    private readonly dataDir: string,
    { openTimeoutMs = 3000 }: CatalogToolsOptions = {}
  ) {
    this.registry = new ProviderRegistry(join(dataDir, 'providers.catalog.json'))
    this.openTimeoutMs = openTimeoutMs
  }

  /** The tools `access` allows, always in the same order. */
  list(access: AssistantAccess | null): McpTool[] {
    if (access === null) return []
    return access === 'write' ? [...this.reading(), ...this.writing()] : this.reading()
  }

  private async catalog(): Promise<ProviderManifest[]> {
    await this.registry.refresh()
    if (!this.registry.isKnown) throw new ToolError('The catalog of providers cannot be read. Ask the person to open Glaia, then try again.')
    return this.registry.list()
  }

  private async find(id: string): Promise<{ provider: ProviderManifest; position: number }> {
    const providers = await this.catalog()
    const index = providers.findIndex((provider) => provider.id === id)
    if (index < 0) throw new ToolError(`There is no provider with id "${id}". Use list_providers for the ids.`)
    return { provider: providers[index]!, position: index + 1 }
  }

  /** Two providers with one name cannot be told apart in the sidebar. */
  private async refuseTakenName(wanted: string, except?: string): Promise<void> {
    const taken = (await this.catalog()).find((provider) => provider.id !== except && sameName(provider.name, wanted))
    if (taken) throw new ToolError(`"${taken.name}" (id "${taken.id}") already has this name. Choose another one.`)
  }

  /** Leaves the request where the open app sees it; false when nobody takes it. */
  private async askToOpen(providerId: string): Promise<boolean> {
    const file = join(this.dataDir, OPEN_REQUEST_FILE)
    const temp = `${file}.${process.pid}.tmp`
    await fs.writeFile(temp, JSON.stringify({ providerId }), 'utf8')
    await fs.rename(temp, file)
    const end = Date.now() + this.openTimeoutMs
    while (Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      if (!(await fs.stat(file).then(() => true, () => false))) return true
    }
    // Taken back: opened later, it would surprise the person.
    return !(await fs.rm(file).then(() => true, () => false))
  }

  private reading(): McpTool[] {
    return [
      {
        name: 'list_providers',
        title: 'List providers',
        description: 'The AI providers in the sidebar of Glaia, in order: id, name and address.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: reads,
        run: async (args) => {
          checked(() => Nothing.parse(args))
          return text((await this.catalog()).map(brief))
        },
      },
      {
        name: 'get_provider',
        title: 'Provider details',
        description: 'One provider of Glaia: address, position in the sidebar, note, and what its site is allowed to do.',
        inputSchema: { type: 'object', properties: { id: ID }, required: ['id'], additionalProperties: false },
        annotations: reads,
        run: async (args) => {
          const { provider, position } = await this.find(checked(() => ById.parse(args)).id)
          return text(full(provider, position))
        },
      },
    ]
  }

  private writing(): McpTool[] {
    return [
      {
        name: 'add_provider',
        title: 'Add a provider',
        description:
          'Adds an AI site to the end of the sidebar of Glaia. The address must start with https://. Pop-ups, notifications and reading the clipboard stay off: only the person can allow them.',
        inputSchema: {
          type: 'object',
          properties: { name: NAME, url: { type: 'string', description: 'First page of the site, starting with https://.' }, description: DESCRIPTION },
          required: ['name', 'url'],
          additionalProperties: false,
        },
        annotations: { ...writes, idempotentHint: false },
        run: async (args) => {
          const fields = checked(() => Add.parse(args))
          if (!slugify(fields.name)) throw new ToolError('name: use at least one letter from a to z or a digit')
          await this.refuseTakenName(fields.name)
          const provider = checked(() => newProvider({ ...fields, startUrl: fields.url }))
          // A renamed provider keeps the id its first name gave it.
          const holder = this.registry.get(provider.id)
          if (holder) throw new ToolError(`The id "${holder.id}" this name gives belongs to "${holder.name}". Choose another name.`)
          await this.registry.create(provider)
          return text(full(provider, this.registry.list().length))
        },
      },
      {
        name: 'update_provider',
        title: 'Change a provider',
        description:
          'Changes the name, note or address of a provider of Glaia. The address can change only within the same site: to use another site, add a provider.',
        inputSchema: {
          type: 'object',
          properties: {
            id: ID,
            name: NAME,
            url: { type: 'string', description: 'New first page, on the same site and starting with https://.' },
            description: { ...DESCRIPTION, description: 'A short note about the provider; empty to remove it.' },
          },
          required: ['id'],
          additionalProperties: false,
        },
        annotations: writes,
        run: async (args) => {
          const { id, ...wanted } = checked(() => Update.parse(args))
          const { provider } = await this.find(id)
          if (wanted.name !== undefined) await this.refuseTakenName(wanted.name, id)
          // The person signs in where this address leads: an assistant never moves it to another site.
          if (wanted.url !== undefined && !staysOnSite(wanted.url, provider.startUrl)) {
            throw new ToolError(`"${provider.name}" is on ${new URL(provider.startUrl).host}: its address cannot move to another site. Add a new provider instead.`)
          }
          const updated = checked(() =>
            ProviderManifestSchema.parse({
              ...provider,
              name: wanted.name ?? provider.name,
              startUrl: wanted.url ?? provider.startUrl,
              description: (wanted.description ?? provider.description) || undefined,
            })
          )
          await this.registry.update(updated)
          return text(full(updated, (await this.find(id)).position))
        },
      },
      {
        name: 'reorder_providers',
        title: 'Order the providers',
        description: 'Sets the order of the sidebar of Glaia. Give the id of every provider exactly once, in the new order.',
        inputSchema: {
          type: 'object',
          properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Every provider id, in the new order.' } },
          required: ['ids'],
          additionalProperties: false,
        },
        annotations: writes,
        run: async (args) => {
          const { ids } = checked(() => Reorder.parse(args))
          const known = (await this.catalog()).map(({ id }) => id)
          if (ids.length !== known.length || new Set(ids).size !== ids.length || ids.some((id) => !known.includes(id))) {
            throw new ToolError(`The order must name each of these ids exactly once: ${known.join(', ')}`)
          }
          return text((await this.registry.reorder(ids)).map(brief))
        },
      },
      {
        name: 'open_provider',
        title: 'Show a provider',
        description: 'Shows a provider in the window of Glaia, which must already be open. The content of its page stays out of reach of these tools.',
        inputSchema: { type: 'object', properties: { id: ID }, required: ['id'], additionalProperties: false },
        annotations: writes,
        run: async (args) => {
          const { provider } = await this.find(checked(() => ById.parse(args)).id)
          if (!(await this.askToOpen(provider.id))) {
            throw new ToolError('Glaia is not open. Ask the person to open it, then try again.')
          }
          return [`Glaia shows ${provider.name}.`]
        },
      },
    ]
  }
}
