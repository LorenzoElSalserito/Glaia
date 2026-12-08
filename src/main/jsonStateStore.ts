import { dirname } from 'path'
import { promises as fs } from 'fs'

/**
 * Small JSON state file owned by the main process (donation appeal, update
 * reminder). Writes are atomic and go through a queue, so two updates never
 * overwrite each other.
 */
export class JsonStateStore<T> {
  private state: T
  private queue: Promise<void> = Promise.resolve()

  constructor(
    private readonly filePath: string,
    private readonly normalize: (raw: unknown) => T,
    private readonly defaults: () => T
  ) {
    this.state = defaults()
  }

  public async load(): Promise<void> {
    try {
      this.state = this.normalize(JSON.parse(await fs.readFile(this.filePath, 'utf8')))
    } catch {
      this.state = this.defaults()
    }
  }

  public get(): T {
    return this.state
  }

  public async update(change: (state: T) => T): Promise<T> {
    this.state = change(this.state)
    const snapshot = this.state
    this.queue = this.queue.catch(() => {}).then(() => this.write(snapshot))
    await this.queue
    return snapshot
  }

  private async write(state: T): Promise<void> {
    const tmp = `${this.filePath}.tmp`
    await fs.mkdir(dirname(this.filePath), { recursive: true })
    await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8')
    await fs.rename(tmp, this.filePath)
  }
}
