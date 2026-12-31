import { ProviderManifestSchema, type ProviderManifest } from './contracts/provider'

/** Id of a provider made from its name: lowercase words joined by hyphens. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '')
}

/** Where the site keeps its session, apart from every other provider. */
export function defaultPartition(id: string): string {
  return `persist:provider.${id}.default`
}

/** Copy buttons work from the start; every other permission waits for the person. */
export const NEW_PROVIDER_PERMISSIONS = {
  allowPopups: false,
  allowNotifications: false,
  allowClipboardRead: false,
  allowClipboardWrite: true,
} as const

/** A provider with what the form asks first, and the form's own defaults for the rest. */
export function newProvider(fields: { name: string; startUrl: string; description?: string | undefined }): ProviderManifest {
  const id = slugify(fields.name)
  return ProviderManifestSchema.parse({
    schemaVersion: '1.0',
    id,
    name: fields.name,
    startUrl: fields.startUrl,
    partition: defaultPartition(id),
    ...(fields.description ? { description: fields.description } : {}),
    ...NEW_PROVIDER_PERMISSIONS,
  })
}
