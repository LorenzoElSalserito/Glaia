import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assistantLaunch, installAssistantServer, ownAppImage } from '../../src/main/assistantServer'
import { takeOpenRequest } from '../../src/main/dataFolder'
import { DEFAULT_PROVIDERS, ProviderRegistry } from '../../src/main/registry'
import { readAssistantAccess, type AssistantAccess } from '../../src/mcp/access'
import { CatalogTools } from '../../src/mcp/catalogTools'

let dir: string
let app: ProviderRegistry
let tools: CatalogTools
const catalog = () => path.join(dir, 'providers.catalog.json')

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glaia-tools-'))
  app = new ProviderRegistry(catalog())
  await app.load()
  tools = new CatalogTools(dir, { openTimeoutMs: 300 })
})
afterEach(() => fs.rm(dir, { recursive: true, force: true }))

async function call(name: string, args: Record<string, unknown> = {}, access: AssistantAccess = 'write') {
  const tool = tools.list(access).find((item) => item.name === name)
  if (!tool) throw new Error(`not offered: ${name}`)
  const [text] = await tool.run(args)
  try {
    return JSON.parse(text!)
  } catch {
    return text
  }
}

describe('what an assistant is offered', () => {
  it('nothing, reading, or reading and changing', () => {
    const names = (access: AssistantAccess | null) => tools.list(access).map(({ name }) => name)
    expect(names(null)).toEqual([])
    expect(names('read')).toEqual(['list_providers', 'get_provider'])
    expect(names('write')).toEqual([...names('read'), 'add_provider', 'update_provider', 'reorder_providers', 'open_provider'])
    for (const tool of tools.list('read')) expect(tool.annotations.readOnlyHint).toBe(true)
  })

  it('follows the settings of the app, and nothing readable means nothing', async () => {
    const settings = path.join(dir, 'settings.json')
    expect(await readAssistantAccess(dir)).toBeNull()
    for (const [written, access] of [['{', null], ['{"schemaVersion":"1.0"}', null], ['{"schemaVersion":"1.0","assistantAccess":"off"}', null], ['{"schemaVersion":"1.0","assistantAccess":"read"}', 'read']] as const) {
      await fs.writeFile(settings, written)
      expect(await readAssistantAccess(dir)).toBe(access)
    }
  })
})

describe('reading', () => {
  it('lists the sidebar in order and gives the details of one provider', async () => {
    const list = await call('list_providers')
    expect(list).toHaveLength(DEFAULT_PROVIDERS.length)
    expect(list[0]).toEqual({ id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' })
    expect(await call('get_provider', { id: 'claude-ai' })).toEqual({
      id: 'claude-ai', name: 'Claude AI', url: 'https://claude.ai/', position: 4,
      permissions: { popups: false, notifications: false, clipboardRead: false, clipboardWrite: false },
    })
    await expect(call('get_provider', { id: 'nope' })).rejects.toThrow(/no provider with id "nope"/)
    await expect(call('get_provider', {})).rejects.toThrow(/id: Required/)
    await expect(call('list_providers', { all: true })).rejects.toThrow(/all/)
  })

  it('never gives the session, the pages or the cookies of a provider', async () => {
    // The app keeps them in its profile: even next to the catalog, no tool looks at them.
    const session = path.join(dir, 'profile', 'Partitions', 'provider.claude.default')
    await fs.mkdir(session, { recursive: true })
    await fs.writeFile(path.join(session, 'Cookies'), 'SECRET-COOKIE')
    await fs.writeFile(path.join(dir, 'Cookies'), 'SECRET-COOKIE')
    const answers = [await call('list_providers'), await call('get_provider', { id: 'claude-ai' }), await call('update_provider', { id: 'claude-ai', description: 'Mine' })]
    for (const id of ['../profile/Partitions/provider.claude.default/Cookies', 'Cookies', 'persist:provider.claude.default']) {
      answers.push(await call('get_provider', { id }).catch((error: Error) => error.message.replaceAll(id, '')))
    }
    expect(JSON.stringify(answers)).not.toMatch(/SECRET|persist:|artition/)
  })
})

describe('changing', () => {
  it('adds a provider with the rules of the form, and the app sees it', async () => {
    const added = await call('add_provider', { name: ' Le Chat Pro ', url: 'https://pro.example.org/', description: 'Team' })
    expect(added).toMatchObject({ id: 'le-chat-pro', name: 'Le Chat Pro', position: 19, permissions: { popups: false, notifications: false, clipboardRead: false, clipboardWrite: true } })
    expect(await app.refresh()).toBe(true)
    expect(app.get('le-chat-pro')).toMatchObject({ partition: 'persist:provider.le-chat-pro.default', description: 'Team' })
    expect(await app.refresh()).toBe(false)
    for (const [args, reason] of [
      [{ name: 'CHATGPT', url: 'https://x.example/' }, /already has this name/],
      [{ name: 'Plain', url: 'http://x.example/' }, /https/],
      [{ name: 'Broken', url: 'nonsense' }, /url/i],
      [{ name: '   ', url: 'https://x.example/' }, /name/],
      [{ name: '你好', url: 'https://x.example/' }, /a to z/],
      [{ name: 'Popups', url: 'https://x.example/', allowPopups: true }, /allowPopups/],
    ] as const) {
      await expect(call('add_provider', args), args.name).rejects.toThrow(reason)
    }
  })

  it('changes name, note and address, but never moves a provider to another site', async () => {
    expect(await call('update_provider', { id: 'chatgpt', name: 'GPT', url: 'https://chatgpt.com/projects', description: 'Work' }))
      .toMatchObject({ id: 'chatgpt', name: 'GPT', url: 'https://chatgpt.com/projects', description: 'Work', position: 1 })
    expect(await call('update_provider', { id: 'chatgpt', description: '' })).not.toHaveProperty('description')
    for (const url of ['https://chatgpt.com.evil.example/', 'https://evil.example/chatgpt.com', 'https://notchatgpt.com/']) {
      await expect(call('update_provider', { id: 'chatgpt', url }), url).rejects.toThrow(/cannot move to another site/)
    }
    // Up to the domain above, and from there down to any other site: two small steps that together leave it.
    for (const url of ['https://com/', 'https://openai.com/', 'https://chatgpt.com:8443/']) {
      await expect(call('update_provider', { id: 'chatgpt', url }), url).rejects.toThrow(/cannot move to another site/)
    }
    await expect(call('update_provider', { id: 'mistral-le-chat', url: 'https://mistral.ai/' })).rejects.toThrow(/cannot move to another site/)
    expect(await call('update_provider', { id: 'chatgpt', url: 'https://work.chatgpt.com/' })).toMatchObject({ url: 'https://work.chatgpt.com/' })
    expect(await call('update_provider', { id: 'meta-ai', url: 'https://meta.ai/' })).toMatchObject({ url: 'https://meta.ai/' })
    await expect(call('update_provider', { id: 'gemini', name: 'gpt' })).rejects.toThrow(/already has this name/)
    await expect(call('update_provider', { id: 'gemini', partition: 'persist:provider.claude.default' })).rejects.toThrow(/partition/)
  })

  it('neither gives out nor writes a user name and password inside an address', async () => {
    const startUrl = 'https://ada:secret@own.example/chat?model=2'
    await app.create({ ...DEFAULT_PROVIDERS[0], id: 'own', name: 'Own', startUrl, homeUrl: 'https://ada:secret@own.example/' })
    const answers = [await call('list_providers'), await call('get_provider', { id: 'own' }), await call('update_provider', { id: 'own', name: 'Mine' })]
    expect(answers[1]).toMatchObject({ url: 'https://own.example/chat?model=2', homeUrl: 'https://own.example/' })
    expect(JSON.stringify(answers)).not.toMatch(/ada|secret/)
    await app.refresh()
    expect(app.get('own')).toMatchObject({ name: 'Mine', startUrl })
    for (const [tool, args] of [['add_provider', { name: 'New' }], ['update_provider', { id: 'claude-ai' }]] as const) {
      await expect(call(tool, { ...args, url: 'https://ada:secret@claude.ai/' }), tool).rejects.toThrow(/user name or a password/)
    }
  })

  it('keeps what a provider carries and the tools do not show', async () => {
    await app.create({ ...DEFAULT_PROVIDERS[0], id: 'own', name: 'Own', homeUrl: 'https://chatgpt.com/home', userAgentMode: 'custom', customUserAgent: 'Mine/1', allowedHosts: ['a.example'] })
    await call('update_provider', { id: 'own', name: 'Renamed' })
    await app.refresh()
    expect(app.get('own')).toMatchObject({ name: 'Renamed', homeUrl: 'https://chatgpt.com/home', userAgentMode: 'custom', customUserAgent: 'Mine/1', allowedHosts: ['a.example'] })
  })

  it('orders the sidebar only when every provider is named once', async () => {
    const ids = app.list().map(({ id }) => id)
    const next = [...ids].reverse()
    expect((await call('reorder_providers', { ids: next })).map(({ id }: { id: string }) => id)).toEqual(next)
    for (const wrong of [ids.slice(1), [...ids.slice(1), ids[1]!], [...ids, 'other']]) {
      await expect(call('reorder_providers', { ids: wrong })).rejects.toThrow(/exactly once/)
    }
  })

  it('loses nothing when the app and the server change the catalog together', async () => {
    const names = Array.from({ length: 12 }, (_, index) => `Site ${index}`)
    await Promise.all(names.map((name, index) => index % 2
      ? call('add_provider', { name, url: 'https://x.example/' })
      : app.create({ ...DEFAULT_PROVIDERS[0], id: `site-${index}`, name })))
    await app.refresh()
    expect(app.list().map(({ name }) => name)).toEqual(expect.arrayContaining(names))
    expect(app.list()).toHaveLength(DEFAULT_PROVIDERS.length + names.length)
    expect((await fs.readdir(dir)).sort()).toEqual(['providers.catalog.json'])
  })

  it('is not stopped by the lock of a process that ended, even with the clock set back', async () => {
    const lock = `${catalog()}.lock`
    for (const [name, distance] of [['After', -60_000], ['Later', 3_600_000]] as const) {
      await fs.writeFile(lock, '')
      const then = new Date(Date.now() + distance)
      await fs.utimes(lock, then, then)
      expect(await call('add_provider', { name, url: 'https://x.example/' })).toMatchObject({ name })
    }
  })

  it('leaves the known catalog alone when the file is damaged', async () => {
    await fs.writeFile(catalog(), '{"providers": 3}')
    expect(await app.refresh()).toBe(false)
    expect(app.list()).toHaveLength(DEFAULT_PROVIDERS.length)
  })

  it('never writes over a catalog it cannot read, and says so', async () => {
    const damaged = (await fs.readFile(catalog(), 'utf8')).slice(0, -20)
    for (const written of [damaged, '{"providers":[{"id":"broken"}]}', null]) {
      if (written === null) await fs.rm(catalog())
      else await fs.writeFile(catalog(), written)
      tools = new CatalogTools(dir)
      await expect(call('list_providers')).rejects.toThrow(/catalog.*open Glaia/)
      await expect(call('add_provider', { name: 'New', url: 'https://new.example/' })).rejects.toThrow(/open Glaia/)
      await expect(new ProviderRegistry(catalog()).delete('chatgpt')).rejects.toThrow(/cannot be read/)
      expect(await fs.readFile(catalog(), 'utf8').catch(() => null)).toBe(written)
    }
  })

  it('the app starts again from the known providers, and keeps a damaged catalog aside', async () => {
    await fs.writeFile(catalog(), '{"providers":[{"id":"mine"')
    app = new ProviderRegistry(catalog())
    await app.load()
    expect(app.list()).toHaveLength(DEFAULT_PROVIDERS.length)
    expect(await fs.readFile(`${catalog()}.damaged`, 'utf8')).toBe('{"providers":[{"id":"mine"')
  })

  it('an emptied catalog does not take the place of the damaged one kept aside', async () => {
    await fs.writeFile(`${catalog()}.damaged`, 'the providers of the person')
    await fs.writeFile(catalog(), '{"schemaVersion":"1.0","providers":[]}')
    await new ProviderRegistry(catalog()).load()
    expect(await fs.readFile(`${catalog()}.damaged`, 'utf8')).toBe('the providers of the person')
  })

  it('keeps aside a catalog with an entry it does not understand', async () => {
    const written = JSON.stringify({ schemaVersion: '1.0', providers: [DEFAULT_PROVIDERS[0], { id: 'from-the-future' }] })
    await fs.writeFile(catalog(), written)
    app = new ProviderRegistry(catalog())
    await app.load()
    await app.update({ ...DEFAULT_PROVIDERS[0], name: 'Renamed' })
    expect(app.list().map(({ name }) => name)).toEqual(['Renamed'])
    expect(await fs.readFile(`${catalog()}.damaged`, 'utf8')).toBe(written)
  })

  it('keeps aside what it does not understand also when the assistant, or the open app, saves over it', async () => {
    const aside = () => fs.readFile(`${catalog()}.damaged`, 'utf8').catch(() => null)
    const partly = JSON.stringify({ schemaVersion: '1.0', providers: [DEFAULT_PROVIDERS[0], { id: 'by-hand', startUrl: 'http://localhost:3000/' }] })
    await fs.writeFile(catalog(), partly)
    await call('add_provider', { name: 'New', url: 'https://new.example/' })
    expect(await aside()).toBe(partly)

    for (const written of [partly, '{"providers":[{"id":"mine"']) {
      await fs.rm(`${catalog()}.damaged`)
      await fs.writeFile(catalog(), written)
      await app.update({ ...DEFAULT_PROVIDERS[0], name: 'Renamed' })
      expect(await aside()).toBe(written)
    }
    await fs.rm(`${catalog()}.damaged`)
    await app.update({ ...DEFAULT_PROVIDERS[0], name: 'Again' })
    expect(await aside()).toBeNull()
  })

  it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')('keeps aside a catalog it may not read', async () => {
    const written = await fs.readFile(catalog(), 'utf8')
    await fs.chmod(catalog(), 0)
    await new ProviderRegistry(catalog()).load()
    await fs.chmod(`${catalog()}.damaged`, 0o600)
    expect(await fs.readFile(`${catalog()}.damaged`, 'utf8')).toBe(written)
  })

  it('puts the data folder back when it was removed with the app open', async () => {
    await fs.rm(dir, { recursive: true })
    await app.delete('chatgpt')
    expect(JSON.parse(await fs.readFile(catalog(), 'utf8')).providers).toHaveLength(DEFAULT_PROVIDERS.length - 1)
  })

  it('tells a taken id from a taken name, and names without Latin letters from each other', async () => {
    await call('update_provider', { id: 'gemini', name: 'Google' })
    await expect(call('add_provider', { name: 'Gemini', url: 'https://x.example/' })).rejects.toThrow(/id "gemini".*"Google"/)
    await call('update_provider', { id: 'grok', name: '你好' })
    expect(await call('update_provider', { id: 'kimi', name: '世界' })).toMatchObject({ name: '世界' })
    await expect(call('update_provider', { id: 'kimi', name: ' 你好 ' })).rejects.toThrow(/already has this name/)
    await expect(call('add_provider', { name: '世界', url: 'https://x.example/' })).rejects.toThrow(/a to z/)
  })
})

describe('showing a provider', () => {
  it('waits for the open app, and takes the request back when there is none', async () => {
    await expect(call('open_provider', { id: 'gemini' })).rejects.toThrow(/Glaia is not open/)
    expect(await takeOpenRequest(dir)).toBeNull()
    const shown = call('open_provider', { id: 'gemini' })
    let taken: string | null = null
    while (taken === null) {
      taken = await takeOpenRequest(dir)
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(taken).toBe('gemini')
    expect(await shown).toBe('Glaia shows Gemini.')
    await expect(call('open_provider', { id: 'nope' })).rejects.toThrow(/no provider/)
  })
})

describe('the server file', () => {
  it('goes to a fixed place, and an update replaces it', async () => {
    const source = path.join(dir, 'source.cjs')
    const options = { source, userDataDir: path.join(dir, 'profile'), dataDir: dir, execPath: '/opt/Glaia/glaia' }
    await fs.writeFile(source, 'one')
    const target = await installAssistantServer(options)
    await fs.writeFile(source, 'two')
    expect(await installAssistantServer(options)).toBe(target)
    expect(await fs.readFile(target, 'utf8')).toBe('two')
    expect(await fs.readdir(path.dirname(target))).toEqual(['glaia-mcp.cjs'])
  })

  it('is not looked for in the AppImage of another program that started Glaia', () => {
    const env = { APPDIR: '/tmp/.mount_ab', APPIMAGE: '/home/p/Glaia.AppImage' }
    expect(ownAppImage({ env, execPath: '/tmp/.mount_ab/glaia' })).toBe('/home/p/Glaia.AppImage')
    expect(ownAppImage({ env, execPath: '/opt/Glaia/glaia' })).toBeUndefined()
    expect(ownAppImage({ env: {}, execPath: '/opt/Glaia/glaia' })).toBeUndefined()
  })

  it.skipIf(process.platform === 'win32')('is found when the temporary folder is a link', async () => {
    const real = await fs.realpath(dir)
    await fs.mkdir(path.join(real, 'mount'))
    await fs.symlink(path.join(real, 'mount'), path.join(real, 'link'))
    const env = { APPDIR: path.join(real, 'link'), APPIMAGE: '/home/p/Glaia.AppImage' }
    expect(ownAppImage({ env, execPath: path.join(real, 'mount', 'glaia') })).toBe('/home/p/Glaia.AppImage')
  })

  it('an AppImage gets the option its starter would otherwise put first, where Node mode refuses it', async () => {
    const source = path.join(dir, 'source.cjs')
    await fs.writeFile(source, 'one')
    const options = { source, userDataDir: path.join(dir, 'profile'), dataDir: dir, execPath: '/opt/Glaia/glaia' }
    const server = path.join(dir, 'profile', 'mcp', 'glaia-mcp.cjs')
    expect((await assistantLaunch(options)).args).toEqual([server])
    expect(await assistantLaunch({ ...options, appImage: '/home/p/Glaia.AppImage' })).toMatchObject({
      command: '/home/p/Glaia.AppImage', args: [server, '--no-sandbox'],
    })
  })
})
