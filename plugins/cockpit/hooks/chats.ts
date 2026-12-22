import type { EngineInterface, On } from 'claude-code'

import { play } from './sound'

// The person's other cloud chats. A cloud chat is heard only while the app shows it, so the open chat plays
// the sound when another one is over. It reads the account's session list, where the session has the tool for
// it. Chats on a computer need none of this: each plays its own sound, shown or not.

export type ChatState = 'working' | 'waiting' | 'done' | 'failed'
export type Chat = { id: string; state: ChatState }

const SERVER = 'claude-code-remote'
const EVERY_MS = 10_000
// After this many failures in a row the list is left alone for a while.
const MAX_FAILS = 3
const PAUSE_MS = 5 * 60_000

const BUCKETS: Record<string, ChatState> = { WORKING: 'working', BLOCKED: 'waiting', REVIEW_READY: 'done', COMPLETED: 'done', FAILED: 'failed' }

const isRow = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

// The JSON inside the tool's answer, which wraps it in a tag and may add a note after it.
export function readAnswer(text: string): Record<string, unknown> | null {
  const end = text.lastIndexOf('</other-session')
  const body = end < 0 ? text : text.slice(0, end)
  try {
    const parsed: unknown = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1))
    return isRow(parsed) && isRow(parsed.ccr) ? parsed.ccr : null
  } catch {
    return null
  }
}

export function readChats(text: string): Chat[] | null {
  const data = readAnswer(text)?.data
  if (!Array.isArray(data)) return null
  return data.filter(isRow).flatMap(r => {
    const state = BUCKETS[String(r.status_bucket).replace('SESSION_STATUS_BUCKET_', '')]
    if (!state || typeof r.id !== 'string') return []
    // A chat that waits for a permission is in the middle of its turn, not over.
    const needs = isRow(r.post_turn_summary) ? String(r.post_turn_summary.needs_action ?? '') : ''
    return [{ id: r.id, state: state === 'waiting' && needs.startsWith('Approve or deny ') ? 'working' : state }]
  })
}

// The chats whose turn ended between two looks, never this one.
export function ended(before: ReadonlyMap<string, ChatState>, now: readonly Chat[], own: string): Chat[] {
  return now.filter(c => c.id !== own && c.state !== 'working' && before.get(c.id) === 'working')
}

async function ask($: EngineInterface, tool: string, args: Record<string, unknown>) {
  const r = await $.mcp.call(SERVER, tool, args)
  if (r.isError) throw new Error(tool)
  return r.content.map(c => c.text ?? '').join('\n')
}

let seen: Map<string, ChatState> | null = null
let ownId: string | null = null

// The page this chat is open on. `surfaces()` alone is no proof: an app that was quit leaves its page in the
// list for good. Null until a page came or went since the mod loaded.
let page: string | false | null = null
async function isOpen($: EngineInterface) {
  return page === null ? (await $.session.surfaces()).includes('desktop') : page !== false
}
export function registerChats(on: On) {
  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    page = e.clientId
    return next(e)
  })
  on('session.detach', { surface: 'desktop' }, async ($, e, next) => {
    // Another page than the last one that came: that one still shows the chat.
    if (page === null || page === e.clientId) page = false
    return next(e)
  })
}

let fails = 0
let pausedUntil = 0

async function fromList($: EngineInterface, now: number): Promise<Chat[] | null> {
  if (now < pausedUntil) return null
  try {
    // Which row is this chat: the list names sessions by an id of the service's own.
    if (ownId === null) {
      const id = readAnswer(await ask($, 'get_session', {}))?.id
      if (typeof id !== 'string') throw new Error('no id')
      ownId = id
    }
    const chats = readChats(await ask($, 'list_sessions', { limit: 50, mine: true }))
    if (!chats) throw new Error('unreadable list')
    fails = 0
    return chats
  } catch {
    fails += 1
    if (fails >= MAX_FAILS) {
      fails = 0
      pausedUntil = now + PAUSE_MS
    }
    return null
  }
}

async function look($: EngineInterface) {
  // Only the chat that is open speaks for the others.
  if (!(await isOpen($))) {
    seen = null
    return
  }
  const chats = await fromList($, await $.clock.now())
  if (!chats) return
  const over = seen ? ended(seen, chats, ownId ?? '') : []
  seen = new Map(chats.map(c => [c.id, c.state]))
  // Several at once: one sound.
  if (over.length > 0) play($, over.some(c => c.state === 'failed') ? 'error' : 'done')
}

export function startChats($: EngineInterface) {
  let isLooking = false
  $.clock.every(EVERY_MS, () => {
    if (isLooking) return
    isLooking = true
    void look($)
      .catch(() => {})
      .finally(() => {
        isLooking = false
      })
  })
}

// Up to 0.7 the chats of a computer left each other notes in the store; nothing reads them now.
export async function dropOldNotes($: EngineInterface) {
  for (const key of await $.store.keys()) if (/^(chat|answer):/.test(key)) await $.store.delete(key)
}
