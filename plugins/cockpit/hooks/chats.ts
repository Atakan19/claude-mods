import type { EngineInterface } from 'claude-code'

import { alert } from './data'
import { t } from './i18n'

// The person's other chats. The app draws a mod's toasts only for the chat that is open, so the open chat
// says when another one waits, is done or failed. Two sources: the account's session list, where the session
// has the tool for it (cloud sessions), and the mod's own store, which the sessions of one computer share.

export type ChatState = 'working' | 'waiting' | 'done' | 'failed'
export type Chat = { id: string; title: string; state: ChatState; at: number }

const SERVER = 'claude-code-remote'
const EVERY_MS = 10_000
// On coming to a chat, a wait this young was likely missed while switching.
const FRESH_MS = 20_000
// After this many failures in a row the list is left alone for a while.
const MAX_FAILS = 3
const PAUSE_MS = 5 * 60_000
const KEY = 'chat:'
const KEEP_MS = 24 * 3600_000

const BUCKETS: Record<string, ChatState> = { WORKING: 'working', BLOCKED: 'waiting', REVIEW_READY: 'done', COMPLETED: 'done', FAILED: 'failed' }

const isRow = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
// Titles are other sessions' words: shown on one short line, never read as anything else.
const short = (s: string) => {
  const line = s.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()
  return line.length > 50 ? `${line.slice(0, 49)}…` : line
}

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
    return [{ id: r.id, title: short(typeof r.title === 'string' ? r.title : ''), state, at: Date.parse(String(r.updated_at)) || 0 }]
  })
}

// What is worth a toast between two looks; the first look (`before` null) only tells of a wait just begun.
export function news(before: ReadonlyMap<string, ChatState> | null, now: readonly Chat[], own: string, time: number): Chat[] {
  return now.filter(c => {
    if (c.id === own || c.state === 'working') return false
    if (!before) return c.state === 'waiting' && time - c.at < FRESH_MS
    const was = before.get(c.id)
    if (was === undefined) return c.state === 'waiting'
    return was !== c.state && (c.state === 'waiting' || was === 'working' || was === 'waiting')
  })
}

async function ask($: EngineInterface, tool: string, args: Record<string, unknown>) {
  const r = await $.mcp.call(SERVER, tool, args)
  if (r.isError) throw new Error(tool)
  return r.content.map(c => c.text ?? '').join('\n')
}

let seen: { list: Map<string, ChatState> | null; store: Map<string, ChatState> | null } = { list: null, store: null }
let ownId: string | null = null
let fails = 0
let pausedUntil = 0
let isLooking = false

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

async function fromStore($: EngineInterface, now: number): Promise<Chat[]> {
  const chats: Chat[] = []
  for (const key of (await $.store.keys()).filter(k => k.startsWith(KEY))) {
    const row = (await $.store.get(key)) as Omit<Chat, 'id'> | undefined
    if (!row) continue
    if (now - row.at > KEEP_MS) await $.store.delete(key)
    else chats.push({ ...row, id: key.slice(KEY.length) })
  }
  return chats
}

async function look($: EngineInterface, sounds: boolean, toasts: boolean) {
  // Only the chat that is open speaks for the others.
  if (!(await $.session.surfaces()).includes('desktop')) {
    seen = { list: null, store: null }
    return
  }
  const now = await $.clock.now()
  const found: Chat[] = []
  const list = await fromList($, now)
  if (list) {
    found.push(...news(seen.list, list, ownId ?? '', now))
    seen.list = new Map(list.map(c => [c.id, c.state]))
  }
  const local = await fromStore($, now)
  found.push(...news(seen.store, local, await $.session.id(), now))
  seen.store = new Map(local.map(c => [c.id, c.state]))
  for (const [i, c] of found.entries()) {
    const kind = c.state === 'waiting' ? 'decision' : c.state === 'failed' ? 'error' : 'done'
    const say = c.state === 'waiting' ? t().chatWaits : c.state === 'failed' ? t().chatFailed : t().chatDone
    // Several at once: a toast each, one sound.
    await alert($, kind, sounds && i === 0, toasts, say(c.title || t().chatUntitled))
  }
}

export function startChats($: EngineInterface, sounds: boolean, toasts: boolean) {
  $.clock.every(EVERY_MS, () => {
    if (isLooking) return
    isLooking = true
    void look($, sounds, toasts)
      .catch(() => {})
      .finally(() => {
        isLooking = false
      })
  })
}

// This session's own state, for the other sessions of the computer: its folder's name and nothing it says.
let mine: ChatState | null = null
export async function noteOwnState($: EngineInterface, status: 'busy' | 'waiting' | 'idle') {
  // Idle at the start is not a finished turn.
  if (status === 'idle' && mine === null) return
  const state: ChatState = status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : 'done'
  if (state === mine) return
  mine = state
  const title = short((await $.session.root()).split(/[\\/]/).filter(Boolean).at(-1) ?? '')
  await $.store.set(`${KEY}${await $.session.id()}`, { title, state, at: await $.clock.now() })
}
