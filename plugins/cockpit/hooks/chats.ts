import type { EngineInterface, On } from 'claude-code'

import type { Card } from '../types'
import { oneLine } from './brief'
import { dropCard, leaveCards, MAX_CODE, patchCard, showCard } from './cards'
import { alert } from './data'
import { t } from './i18n'
import { getCards } from './state'

// The person's other chats. The app draws a mod's toasts only for the chat that is open, so the open chat
// says when another one waits, is done or failed. Two sources: the account's session list, where the session
// has the tool for it (cloud sessions), and the mod's own store, which the sessions of one computer share.

export type ChatState = 'working' | 'waiting' | 'done' | 'failed'
// What a chat of this computer waits for, for another one's card to answer: the whole call, or a question.
export type Offer = { id: string; kind: 'permission' | 'question'; tool: string; text: string; explain?: string; options?: string[] }
export type Chat = { id: string; title: string; state: ChatState; at: number; text?: string; ask?: Offer }

const SERVER = 'claude-code-remote'
const EVERY_MS = 10_000
// The store is a file of this computer: looked at more often, and for an answer more often still.
const STORE_MS = 3_000
const ANSWER_MS = 1_000
// On coming to a chat, a wait this young was likely missed: no chat was open, or one that cannot tell.
const FRESH_MS = 15 * 60_000
// After this many failures in a row the list is left alone for a while.
const MAX_FAILS = 3
const PAUSE_MS = 5 * 60_000
const KEY = 'chat:'
const ANSWER = 'answer:'
const ANSWER_KEEP_MS = 60_000
// A chat that runs fetches its answer well within this.
const FETCH_MS = 6_000
const KEEP_MS = 24 * 3600_000

const BUCKETS: Record<string, ChatState> = { WORKING: 'working', BLOCKED: 'waiting', REVIEW_READY: 'done', COMPLETED: 'done', FAILED: 'failed' }

const isRow = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
// Titles are other sessions' words: shown on one short line, never read as anything else.
const short = (s: string) => oneLine(s, 50)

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
    // The service's own words on the last turn: what it needs, else what it did.
    const said = isRow(r.post_turn_summary) ? r.post_turn_summary : {}
    const text = [state === 'waiting' ? said.needs_action : said.recent_action, r.task_summary].find(v => typeof v === 'string' && v !== '')
    return [{ id: r.id, title: short(typeof r.title === 'string' ? r.title : ''), state, at: Date.parse(String(r.updated_at)) || 0, ...(typeof text === 'string' ? { text: oneLine(text, 140) } : {}) }]
  })
}

// Shown and sent must be the same words: one that would be cut or cleaned for the card is no option.
const isPlainReply = (v: unknown): v is string => typeof v === 'string' && v !== '' && oneLine(v, 120) === v
const optionsOf = (input: unknown) => {
  const actions = isRow(input) && Array.isArray(input.actions) ? input.actions : []
  return actions.filter(isRow).map(a => a.label).filter(isPlainReply)
}
const askOf = (input: unknown) => (isRow(input) && typeof input.ask === 'string' ? oneLine(input.ask, 200) : '')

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
// Waits this chat already told of, until they are over: coming back does not tell them twice.
const told = new Set<string>()

// The page this chat is open on. `surfaces()` alone is no proof: an app that was quit leaves its page in the
// list for good, and the news went to nobody. Null until a page came or went since the mod loaded.
let page: string | false | null = null
async function isOpen($: EngineInterface) {
  return page === null ? (await $.session.surfaces()).includes('desktop') : page !== false
}
// Cards that went when the person left, by the card's id. One alone was the one clicked; of several it is
// unknown which, so those still waiting come back with the person.
const left = new Set<string>()
export function registerChats(on: On) {
  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    page = e.clientId
    return next(e)
  })
  on('session.detach', { surface: 'desktop' }, async ($, e, next) => {
    // Another page than the last one that came: that one still shows the chat.
    if (page === null || page === e.clientId) {
      page = false
      const gone = await leaveCards($).catch(() => [])
      if (gone.length > 1) for (const id of gone) left.add(id)
    }
    return next(e)
  })

  on('tool.call', { tool: 'WrapUp' }, async ($, e, next) => {
    if (e.agentId === undefined) wrap = { ask: askOf(e), options: optionsOf(e) }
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

async function fromStore($: EngineInterface, now: number): Promise<Chat[]> {
  const chats: Chat[] = []
  for (const key of await $.store.keys()) {
    if (key.startsWith(ANSWER)) {
      // An answer nobody fetched: its ask was settled another way.
      const left = (await $.store.get(key)) as { at?: number } | undefined
      if (now - (left?.at ?? 0) > ANSWER_KEEP_MS) await $.store.delete(key)
      continue
    }
    if (!key.startsWith(KEY)) continue
    const row = (await $.store.get(key)) as Omit<Chat, 'id'> | undefined
    if (!row) continue
    if (now - row.at > KEEP_MS) await $.store.delete(key)
    else chats.push({ ...row, id: key.slice(KEY.length) })
  }
  return chats
}

// The question this chat's turn ends with, for the other chats of the computer to answer.
let wrap: { ask: string; options: string[] } | null = null
export function forgetWrap() {
  wrap = null
}
export async function offerWrap($: EngineInterface) {
  if (wrap && wrap.ask !== '' && wrap.options.length > 0) await offerReply($, wrap.ask, wrap.options)
}

const cardId = (c: Chat) => `chat:${c.id}`
// The service names a permission in English, whatever the chat speaks.
const reasonOf = (text: string) => {
  const tool = /^Approve or deny (\S.*)$/.exec(text)?.[1]
  return tool ? t().cardWaits(tool) : text
}
const urlOf = (c: Chat) => (/^session_\w+$/.test(c.id) ? `https://claude.ai/code/${c.id}` : undefined)
// A chat's news as a card where there is something to press or it failed; the toast alone tells the rest.
export function cardOf(c: Chat, at: number): Card | null {
  // The sign says what kind it is, the title whose; the reason stands below.
  const title = c.title || t().chatUntitled
  const url = urlOf(c)
  const base = { id: cardId(c), at, ...(url ? { url } : {}) }
  if (c.state === 'failed') return { ...base, kind: 'failed', title, text: c.text ?? t().failedShort }
  if (c.state !== 'waiting') return null
  const ask = c.ask
  // A cloud chat is answered over there: a message from here reaches it as another session's word, which
  // it rightly takes for no approval.
  if (!ask) return c.text ? { ...base, kind: 'waiting', title, text: reasonOf(c.text) } : null
  if (ask.kind === 'question') return ask.options ? { ...base, kind: 'question', title, text: ask.text, askId: ask.id, options: ask.options } : null
  // A long call is read where it is asked.
  return ask.text.length <= MAX_CODE ? { ...base, kind: 'waiting', title, text: ask.explain || t().cardWaits(ask.tool), code: ask.text, askId: ask.id } : null
}

// The person pressed a button on a card: the chat that asked fetches the answer from the store. One
// that was not fetched is said.
export async function answerCard($: EngineInterface, card: Card, value: string) {
  if (value === 'retry') {
    await $.prompt.submit({ text: t().cardRetryPrompt })
    return
  }
  if (!card.askId) return
  const key = `${ANSWER}${card.askId}`
  await $.store.set(key, { value, at: await $.clock.now() })
  $.clock.after(FETCH_MS, () => {
    void (async () => {
      if ((await $.store.get(key)) === undefined) return
      await $.store.delete(key)
      $.ui.toast(t().replyLost, { timeoutMs: 10_000 })
    })().catch(() => {})
  })
}

async function tell($: EngineInterface, found: Chat[], sounds: boolean, toasts: boolean) {
  const at = await $.clock.now()
  for (const [i, c] of found.entries()) {
    const kind = c.state === 'waiting' ? 'decision' : c.state === 'failed' ? 'error' : 'done'
    const say = c.state === 'waiting' ? t().chatWaits : c.state === 'failed' ? t().chatFailed : t().chatDone
    const card = cardOf(c, at)
    const isInView = card !== null && (await showCard($, card).catch(() => false))
    // Several at once: one sound. A card in view needs no toast that says the same.
    alert($, kind, sounds && i === 0, toasts && !isInView, say(c.title || t().chatUntitled) + (c.text && !card?.askId && c.state !== 'failed' ? `: ${reasonOf(c.text)}` : ''))
  }
}

// The cards on screen follow their chats: one answered or at work again goes, a sentence that came later is added.
async function follow($: EngineInterface, chats: Chat[]) {
  for (const card of await getCards($)) {
    const c = chats.find(one => cardId(one) === card.id)
    if (!c) continue
    const next = cardOf(c, card.at)
    if (!next) await dropCard($, card.id)
    else if (JSON.stringify(next) !== JSON.stringify(card)) await patchCard($, card.id, next)
  }
}

async function look($: EngineInterface, source: 'list' | 'store', sounds: boolean, toasts: boolean) {
  // Only the chat that is open speaks for the others.
  if (!(await isOpen($))) {
    seen = { list: null, store: null }
    return
  }
  const now = await $.clock.now()
  const chats = source === 'list' ? await fromList($, now) : await fromStore($, now)
  if (!chats) return
  const isFirst = seen[source] === null
  const found = news(seen[source], chats, source === 'list' ? (ownId ?? '') : await $.session.id(), now).filter(c => !isFirst || !told.has(c.id))
  for (const c of chats) if (c.state !== 'waiting') told.delete(c.id)
  for (const c of found) if (c.state === 'waiting') told.add(c.id)
  seen[source] = new Map(chats.map(c => [c.id, c.state]))
  await follow($, chats)
  await tell($, found, sounds, toasts)
  for (const c of chats) {
    if (!left.delete(cardId(c)) || c.state !== 'waiting' || found.includes(c)) continue
    const card = cardOf(c, now)
    if (card) await showCard($, card)
  }
}

export function startChats($: EngineInterface, sounds: boolean, toasts: boolean) {
  for (const [source, ms] of [['store', STORE_MS], ['list', EVERY_MS]] as const) {
    let isLooking = false
    $.clock.every(ms, () => {
      if (isLooking) return
      isLooking = true
      void look($, source, sounds, toasts)
        .catch(() => {})
        .finally(() => {
          isLooking = false
        })
    })
  }
}

// This session's own state, for the other sessions of the computer: its folder's name, what it waits for and
// one sentence on its last turn.
type Row = Omit<Chat, 'id'>
let mine: Row | null = null
// The question the last turn ended with, until the next turn.
let reply: Offer | null = null
async function write($: EngineInterface, patch: Partial<Row> & Pick<Row, 'state'>) {
  const title = short((await $.session.root()).split(/[\\/]/).filter(Boolean).at(-1) ?? '')
  mine = { title, at: await $.clock.now(), ...patch }
  await $.store.set(`${KEY}${await $.session.id()}`, mine)
}

export async function noteOwnState($: EngineInterface, status: 'busy' | 'waiting' | 'idle') {
  // Idle at the start is not a finished turn.
  if (status === 'idle' && mine === null) return
  if (status === 'busy') reply = null
  // A turn that ended with a question still waits for the person.
  if (status === 'idle' && reply) return
  const state: ChatState = status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : 'done'
  if (state !== mine?.state) await write($, { state })
}
export async function noteOwnText($: EngineInterface, text: string) {
  if (mine?.state === 'done') await write($, { state: 'done', text })
}
export async function offerAsk($: EngineInterface, ask: Offer) {
  await write($, { state: 'waiting', ask })
}

async function offerReply($: EngineInterface, text: string, options: string[]) {
  const id = `${(await $.clock.now()).toString(36)}-${await $.session.id()}-reply`
  const offer: Offer = { id, kind: 'question', tool: 'WrapUp', text, options }
  reply = offer
  await offerAsk($, offer)
  const listen = () => {
    $.clock.after(ANSWER_EVERY, () => {
      if (reply !== offer) return
      void takeAnswer($, id)
        .then(async value => {
          const picked = value !== null && /^o\d$/.test(value) ? options[Number(value.slice(1))] : undefined
          if (!picked) return listen()
          reply = null
          await $.prompt.submit({ text: picked })
        })
        .catch(listen)
    })
  }
  listen()
}

// What the person pressed on another chat's card, once; null while nothing came.
export async function takeAnswer($: EngineInterface, askId: string): Promise<string | null> {
  const key = `${ANSWER}${askId}`
  const row = (await $.store.get(key)) as { value?: unknown } | undefined
  if (!row) return null
  await $.store.delete(key)
  return typeof row.value === 'string' ? row.value : null
}
export const ANSWER_EVERY = ANSWER_MS
