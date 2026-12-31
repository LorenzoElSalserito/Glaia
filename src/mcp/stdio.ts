/**
 * The stdio transport of MCP: one JSON message per line, answers on the
 * output, nothing else there. Requests run one after the other; a cancelled
 * one that has not answered yet never does.
 */
import type { Readable, Writable } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { errorResponse, RPC, type McpResponse, type McpServer } from './protocol'

/** A line longer than this is not a request of these tools: it is dropped while it arrives. */
const MAX_LINE_LENGTH = 32 * 1024 * 1024

interface StdioOptions {
  input: Readable
  output: Writable
  server: McpServer
  /** Asked before each message: false stops the server without an answer. */
  allowed: () => Promise<boolean>
}

/**
 * The lines of the input, null for one too long. They end with "\n" alone:
 * readline also ends them on U+2028 and U+2029, which JSON allows in a text.
 */
function readLines(input: Readable, onLine: (line: string | null) => void, onEnd: () => void): void {
  const decoder = new StringDecoder('utf8')
  let line: string | null = ''
  const add = (text: string) => {
    if (line !== null) line = line.length + text.length > MAX_LINE_LENGTH ? null : line + text
  }
  input.on('data', (chunk: Buffer) => {
    const [rest = '', ...next] = decoder.write(chunk).split('\n')
    add(rest)
    for (const text of next) {
      onLine(line)
      line = ''
      add(text)
    }
  })
  input.on('end', () => {
    onLine(line)
    onEnd()
  })
}

/** Serves until the input ends (`closed`) or access is refused (`refused`). */
export function serveStdio({ input, output, server, allowed }: StdioOptions): Promise<'closed' | 'refused'> {
  return new Promise((resolve) => {
    const waiting = new Set<string | number>()
    const cancelled = new Set<string | number>()
    let queue = Promise.resolve()
    let refused = false

    const send = (response: McpResponse) => {
      output.write(`${JSON.stringify(response)}\n`)
    }

    const answer = async (message: unknown, id: string | number | null) => {
      if (refused) return
      if (!(await allowed())) {
        refused = true
        resolve('refused')
        return
      }
      if (id !== null && cancelled.delete(id)) return void waiting.delete(id)
      const response = await server.handle(message)
      if (id !== null) waiting.delete(id)
      if (response && !(id !== null && cancelled.delete(id))) send(response)
    }

    const read = (line: string | null) => {
      if (refused || line?.trim() === '') return
      let message: unknown
      try {
        if (line === null) throw new Error('too long')
        message = JSON.parse(line)
      } catch {
        queue = queue.then(async () => {
          if (!refused && (await allowed())) send(errorResponse(undefined, RPC.parse, 'Parse error'))
        })
        return
      }
      const { id, method, params } = (message ?? {}) as { id?: unknown; method?: unknown; params?: { requestId?: unknown } }
      if (method === 'notifications/cancelled') {
        // Read at once, not in turn: the request it names may still be waiting.
        const target = params?.requestId as string | number
        if (waiting.has(target)) cancelled.add(target)
        return
      }
      const requestId = typeof id === 'string' || typeof id === 'number' ? id : null
      if (requestId !== null) waiting.add(requestId)
      queue = queue.then(() => answer(message, requestId))
    }
    readLines(input, read, () => void queue.then(() => resolve('closed')))
  })
}
