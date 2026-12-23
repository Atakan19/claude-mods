import type { EngineInterface } from 'claude-code'

import type { DeckDoor, DeckRow } from './deck'
import { type DeckKey, isSigned } from './p256'

// A chat in the cloud has no folder in common with the Stream Deck. Its mailbox is the database of the person's
// own private artifact "Claude Deck", which an app on their computer carries to that folder and back:
// `chats/<chat>` holds the chat's row, `orders/<chat>` what was pressed. Orders count only with the signature
// of that app, whose public key is read once, as the chat begins.

const SERVER = 'claude-artifacts'
const TITLE = 'Claude Deck'
// A chat at work or waiting says this often that it still lives; one at rest says nothing.
const BEAT_MS = 60_000
const FRESH_MS = 10 * 60_000
const WRITES = /^mcp__claude-artifacts__db_(write|write_files|str_replace)$/

type Found = { slug: string; url: string; key: DeckKey }
let link: Found | null = null

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

async function ask($: EngineInterface, tool: string, args: Record<string, unknown>) {
  const r = await $.mcp.call(SERVER, tool, args)
  const texts = r.content.map(c => ('text' in c && typeof c.text === 'string' ? c.text : ''))
  if (r.isError) throw new Error(texts.join(' ').slice(0, 200))
  return texts
}
function parse(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text)
    return isRecord(v) ? v : null
  } catch {
    return null
  }
}
// The document stands in a tag of its own, after a summary that says its version.
export function readDoc(texts: readonly string[]): { data: Record<string, unknown> | null; version: number | null } {
  const summary = texts.map(parse).find(v => v && 'exists' in v)
  const inside = /<(untrusted-document-\w+)>\n([\s\S]*)\n<\/\1>/.exec(texts.join('\n'))?.[2]
  return { data: inside && summary?.exists === true ? parse(inside) : null, version: typeof summary?.version === 'number' ? summary.version : null }
}

async function find($: EngineInterface): Promise<Found | null> {
  const list = (await ask($, 'list_artifacts', { query: TITLE })).map(parse).find(v => Array.isArray(v?.artifacts))?.artifacts as unknown[] | undefined
  for (const a of (list ?? []).filter(isRecord)) {
    if (a.title !== TITLE || a.rel !== 'mine' || typeof a.slug !== 'string') continue
    const { data } = readDoc(await ask($, 'db_get', { slug: a.slug, path: 'keys/pc' }).catch(() => []))
    if (typeof data?.x === 'string' && typeof data.y === 'string') return { slug: a.slug, url: String(a.url ?? ''), key: { x: data.x, y: data.y } }
  }
  return null
}

// The JSON inside the answer, which wraps it in a tag and may add a note after it.
function readSession(text: string) {
  const end = text.lastIndexOf('</other-session')
  const body = end < 0 ? text : text.slice(0, end)
  const ccr = parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1))?.ccr
  return isRecord(ccr) ? ccr : null
}
async function session($: EngineInterface) {
  const r = await $.mcp.call('claude-code-remote', 'get_session', {})
  return r.isError ? null : readSession(r.content.map(c => ('text' in c ? c.text : '')).join('\n'))
}

export async function linkDoor($: EngineInterface, ownId: string): Promise<DeckDoor | null> {
  const found = await find($)
  if (!found) return null
  link = found
  // Claude Code's own id changes with each new container, the cloud's stays with the chat.
  const cloudId = (await session($).catch(() => null))?.id
  const id = typeof cloudId === 'string' && /^[\w-]+$/.test(cloudId) ? cloudId : ownId
  const { slug, key } = found
  let version: number | null | undefined
  let last = ''
  let savedAt = 0
  const seen = new Set<string>()

  async function write(data: Record<string, unknown>, isRetry = false): Promise<void> {
    const path = `chats/${id}`
    if (version === undefined || isRetry) version = readDoc(await ask($, 'db_get', { slug, path })).version
    try {
      const [text = ''] = await ask($, 'db_write', { slug, ops: [{ op: 'set', path, data, ...(version === null ? {} : { ifVersion: version }) }] })
      const result = parse(text)?.results
      version = Array.isArray(result) && typeof result[0]?.version === 'number' ? result[0].version : undefined
    } catch (error) {
      if (isRetry) throw error
      await write(data, true)
    }
  }

  return {
    id,
    // The way takes a second or two, and the computer's clock need not be this one's.
    staleMs: 45_000,
    title: async () => {
      const title = (await session($))?.title
      return typeof title === 'string' ? title : null
    },
    save: async (row: DeckRow) => {
      // Nobody has asked this chat for anything yet.
      if (row.state === 'idle' && row.asks.length === 0) return
      const { beat, usage, ...rest } = row
      const now = JSON.stringify(rest)
      const isAlive = row.state === 'working' || row.state === 'waiting'
      if (now === last && (!isAlive || beat - savedAt < BEAT_MS)) return
      await write({ ...rest, ...(usage ? { usage } : {}), savedAt: beat })
      last = now
      savedAt = beat
    },
    orders: async () => {
      const { data } = readDoc(await ask($, 'db_get', { slug, path: `orders/${id}` }))
      const fresh: string[] = []
      for (const o of Array.isArray(data?.list) ? data.list.filter(isRecord) : []) {
        if (typeof o.body !== 'string' || typeof o.sig !== 'string' || seen.has(o.sig)) continue
        seen.add(o.sig)
        if (await isSigned(`${id}\n${o.body}`, o.sig, key)) fresh.push(o.body)
      }
      return fresh
    },
    close: async () => {
      if (typeof version === 'number') await ask($, 'db_write', { slug, ops: [{ op: 'delete', path: `chats/${id}`, ifVersion: version }] })
    },
    pace: (row, now) => (row.state === 'waiting' ? 1_000 : row.state === 'working' ? 3_000 : row.state === 'idle' ? 60_000 : now - row.at < FRESH_MS ? 2_000 : 15_000),
  }
}

// Claude has the same tools for the database as this mod: it must not answer its own questions there.
export function isDeckWrite(tool: string, input: Record<string, unknown>) {
  if (!WRITES.test(tool)) return false
  // Before the mailbox is found, the key that orders are checked with must not be Claude's own.
  if (!link) return JSON.stringify(input).includes('keys/pc')
  const slug = String(input.slug ?? '')
  return slug.toLowerCase() === link.slug || (link.url !== '' && slug.includes(link.url.split('/').at(-1)!))
}
