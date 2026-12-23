import type { EngineInterface, On } from 'claude-code'

import { dropAsks } from './ask'
import { beginHandoff, handoffAfterTurn } from './handoff'
import { isDeckWrite, linkDoor } from './link'

// A Stream Deck shows what Claude waits for and answers it. The way there is a folder in the person's home:
// every chat keeps a file on itself in `sessions/`, the Stream Deck's plugin lays an answer into `inbox/<chat>/`.
// That plugin makes the folder; without it nothing is written. Files and no port: only what runs as this person
// can read or answer. A chat in the cloud takes the way in link.ts.

export type DeckQuestion = { question: string; header?: string; isMulti?: boolean; options: { label: string; description?: string }[] }
// `value` is what a device sends back: allow, always or deny; for a question a JSON list with one text each.
export type DeckAsk = { id: string; kind: 'permission' | 'question'; tool: string; text: string; by?: string; explain?: string; canAlways?: boolean; questions?: DeckQuestion[] }
type State = 'idle' | 'working' | 'waiting' | 'done' | 'failed'
export type DeckRow = {
  v: 1
  id: string
  title: string
  folder: string
  state: State
  // When the state began, and when the chat last said it is alive.
  at: number
  beat: number
  isOpen: boolean
  asks: DeckAsk[]
  // What the turn ended with: Claude's question and the answers it suggests.
  reply?: { id: string; text: string; options: string[] }
  usage?: { context: number; tokens: number; model: string; fiveHour?: number; sevenDay?: number }
  // From this many tokens on a handoff is worth it; without it, the key is off.
  handoffAt?: number
}

// The way to the Stream Deck and back. `pace` is the time to the next look for orders.
export type DeckDoor = {
  // The chat's name in the mailbox, where it is not the session's own id.
  id?: string
  staleMs: number
  title?: () => Promise<string | null>
  save: (row: DeckRow) => Promise<unknown>
  orders: () => Promise<string[]>
  close: () => Promise<unknown>
  pace: (row: DeckRow, now: number) => number
}

const LOOK_MS = 300
const IDLE_LOOK_MS = 1_000
const BEAT_MS = 10_000
// Without the person's app there is no way out of the cloud: asked for again only now and then.
const FIND_MS = 5 * 60_000
const FAIL_MS = 10_000
// A command this old was meant for something else.
const STALE_MS = 15_000
const MAX_PROMPT = 4_000

type Waiting = { ask: DeckAsk; accept: (value: string) => boolean; settle: (value: string) => unknown }
let starting: Promise<unknown> = Promise.resolve()
let isWaiting = false
// The size in tokens from which a handoff is worth it; 0 where the person turned it off.
let handoffAt = 0
let model = ''
let door: DeckDoor | null = null
let triedAt: number | null = null
let row: DeckRow | null = null
let turnId: string | null = null
let wrap: { text: string; options: string[] } | null = null
let suggestion = ''
let count = 0
const waiting = new Map<string, Waiting>()

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const short = (s: string) => {
  const line = s.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 59)}…` : line
}
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

// Once the search for a Stream Deck that runs is over: an ask right at the start is not lost to it.
export async function isDeckOn() {
  await starting
  return row !== null
}

// Whether the app shows the person something to answer.
export const isDialogUp = () => isWaiting

// Where the engine has no limits for a moment, the last ones stay.
async function usage($: EngineInterface): Promise<DeckRow['usage']> {
  const u = await $.session.usage()
  const used = (kind: string) => u.rateLimits.find(l => l.kind === kind)?.percentUsed
  const five = used('five_hour') ?? row?.usage?.fiveHour
  const seven = used('seven_day') ?? row?.usage?.sevenDay
  // Right after /clear the engine has no size: a new conversation holds next to nothing.
  return { context: u.context.percent ?? 0, tokens: u.context.tokens ?? 0, model, ...(five === undefined ? {} : { fiveHour: five }), ...(seven === undefined ? {} : { sevenDay: seven }) }
}

// One write after the other, each with the row as it stands then.
let queue: Promise<unknown> = Promise.resolve()
function save($: EngineInterface) {
  queue = queue
    .then(async () => {
      if (!row || !door) return
      row.beat = await $.clock.now()
      row.usage = await usage($).catch(() => row?.usage)
      row.asks = [...waiting.values()].map(w => w.ask)
      await door.save(row)
    })
    .catch(() => {})
  return queue
}
async function change($: EngineInterface, patch: Partial<DeckRow>) {
  if (!row) return
  if (patch.state && patch.state !== row.state) row.at = await $.clock.now()
  Object.assign(row, patch)
  if ('reply' in patch && patch.reply === undefined) delete row.reply
  await save($)
}

// What Claude waits for, for the devices to show and to answer; `settle` gets only what `accept` lets through.
export async function offerDeck($: EngineInterface, ask: DeckAsk, accept: Waiting['accept'], settle: Waiting['settle']) {
  if (!row) return
  waiting.set(ask.id, { ask, accept, settle })
  await save($)
}
export async function closeDeck($: EngineInterface, id: string) {
  if (waiting.delete(id)) await save($)
}

// Every question with its choices, several to one included; null for a form a key cannot fill.
export function deckQuestions(input: unknown): DeckQuestion[] | null {
  const list = isRecord(input) ? input.questions : undefined
  if (!Array.isArray(list) || list.length === 0) return null
  const read = list.filter(isRecord).map((q): DeckQuestion | null => {
    const options = Array.isArray(q.options) ? q.options.filter(isRecord).filter(o => isText(o.label)) : []
    if (!isText(q.question) || options.length < 2 || (q.kind !== undefined && q.kind !== 'choice')) return null
    return {
      question: q.question,
      ...(isText(q.header) ? { header: q.header } : {}),
      ...(q.multiSelect === true ? { isMulti: true } : {}),
      options: options.map(o => ({ label: String(o.label), ...(isText(o.description) ? { description: o.description } : {}) })),
    }
  })
  return read.length === list.length && read.every(q => q !== null) ? (read as DeckQuestion[]) : null
}
// One text for each question, made of its own choices alone.
export function readDeckAnswers(value: string, questions: readonly DeckQuestion[]): string[] | null {
  try {
    const given: unknown = JSON.parse(value)
    if (!Array.isArray(given) || given.length !== questions.length) return null
    const texts = questions.map((q, i) => {
      const picks: unknown[] = Array.isArray(given[i]) ? given[i] : [given[i]]
      const isFine = picks.length > 0 && (q.isMulti || picks.length === 1) && picks.every(p => q.options.some(o => o.label === p))
      return isFine ? picks.join(', ') : null
    })
    return texts.every(t => t !== null) ? (texts as string[]) : null
  } catch {
    return null
  }
}

async function obey($: EngineInterface, raw: string) {
  const order: unknown = JSON.parse(raw)
  if (!door || !isRecord(order) || typeof order.at !== 'number' || Math.abs((await $.clock.now()) - order.at) > door.staleMs) return
  if (typeof order.askId === 'string' && typeof order.value === 'string') {
    const w = waiting.get(order.askId)
    if (w?.accept(order.value)) await w.settle(order.value)
    return
  }
  if (order.do === 'stop' && turnId !== null) await $.turn.abort({ turnId })
  if (order.do === 'handoff' && turnId === null && handoffAt > 0) beginHandoff($)
  if (order.do === 'prompt' && isText(order.text)) {
    // An answer to a question that is no longer the last word goes nowhere.
    if (typeof order.replyId === 'string' && order.replyId !== row?.reply?.id) return
    await change($, { reply: undefined })
    void $.prompt.submit({ text: order.text.slice(0, MAX_PROMPT) }).catch(() => {})
  }
}

async function fileDoor($: EngineInterface, id: string): Promise<DeckDoor | null> {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  if (!home) return null
  const root = `${home.replace(/\\/g, '/').replace(/\/$/, '')}/.claude-deck`
  if (!(await $.fs.exists(`${root}/sessions`).catch(() => false))) return null
  const inbox = `${root}/inbox/${id}`
  return {
    staleMs: STALE_MS,
    save: row => $.fs.write(`${root}/sessions/${id}.json`, JSON.stringify(row)),
    orders: async () => {
      if (!(await $.fs.exists(inbox))) return []
      const found: string[] = []
      for (const file of (await $.fs.list(inbox)).filter(f => f.kind === 'file' && /^[\w-]+\.json$/.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        found.push(await $.fs.read(`${inbox}/${file.name}`))
        // Gone before it is obeyed: an order counts once.
        await $.fs.remove(`${inbox}/${file.name}`)
      }
      return found
    },
    close: () => $.fs.remove(`${root}/sessions/${id}.json`),
    pace: row => (row.state === 'waiting' || row.state === 'working' ? LOOK_MS : IDLE_LOOK_MS),
  }
}

async function look($: EngineInterface) {
  for (const raw of (await door?.orders()) ?? []) await obey($, raw).catch(() => {})
}

async function begin($: EngineInterface) {
  const now = await $.clock.now()
  // In the cloud never the folder: there it would be Claude's own to write.
  const isCloud = (await $.env.get('CLAUDE_CODE_REMOTE')) === 'true'
  if (isCloud && triedAt !== null && now - triedAt < FIND_MS) return
  triedAt = now
  const id = (await $.session.id()).replace(/[^\w-]/g, '')
  const found = isCloud ? await linkDoor($, id) : await fileDoor($, id)
  if (!found || row) return
  const folder = (await $.session.root()).split(/[\\/]/).filter(Boolean).at(-1) ?? ''
  door = found
  // Found in the middle of a turn: the chat is at work.
  row = { v: 1, id: found.id ?? id, title: folder, folder, state: isWaiting ? 'waiting' : turnId === null ? 'idle' : 'working', at: now, beat: now, isOpen: (await $.session.surfaces()).includes('desktop'), asks: [], ...(handoffAt > 0 ? { handoffAt } : {}) }
  await rename($)
  await save($)
  // A short tick, since the pace changes with the state: a question must not wait for the look of a chat at rest.
  let nextAt = 0
  let lookedAt = now
  const loop = () => {
    $.clock.after(LOOK_MS, () => {
      void (async () => {
        const time = await $.clock.now()
        if (!row || time < nextAt || time - lookedAt < found.pace(row, time)) return
        lookedAt = time
        await look($).catch(() => {
          nextAt = time + FAIL_MS
        })
      })()
        .catch(() => {})
        .finally(() => row && loop())
    })
  }
  loop()
}
// The cloud names a chat by itself, a while after it began.
async function rename($: EngineInterface) {
  const title = await door?.title?.().catch(() => null)
  if (title && row) await change($, { title: short(title) })
}

function start($: EngineInterface) {
  // In the background: the way to the cloud's mailbox must not hold up the session's start.
  starting = begin($).catch(() => {})
  // The device may come later than the chat; until then one look at the folder is all it costs.
  $.clock.every(BEAT_MS, () => void (row ? save($) : begin($)).catch(() => {}))
}
function deckState($: EngineInterface, status: 'busy' | 'waiting' | 'idle') {
  isWaiting = status === 'waiting'
  if (!row) return
  const rest: State = row.state === 'failed' || row.state === 'idle' ? row.state : 'done'
  void change($, { state: status === 'waiting' ? 'waiting' : status === 'busy' ? 'working' : rest })
}
function turnStart($: EngineInterface, id: string) {
  turnId = id
  wrap = null
  suggestion = ''
  void change($, { state: 'working', reply: undefined })
}
function turnEnd($: EngineInterface, e: { reason: string; isAborted: boolean }) {
  turnId = null
  void rename($)
  if (e.isAborted) void change($, { state: 'done' })
  else if (e.reason !== 'answer') void change($, { state: 'failed' })
  else {
    count += 1
    void change($, { state: 'done', ...(wrap ? { reply: { id: `r${count}-${row?.at ?? 0}`, ...wrap } } : {}) })
  }
}

export function registerDeck(on: On, handoff: number) {
  handoffAt = handoff

  on('session.start', async ($, e, next) => {
    // Until the first turn names the model, the settings' choice stands in.
    const chosen = (await $.settings.read().catch(() => null))?.model
    if (!model && typeof chosen === 'string') model = chosen
    start($)
    return next(e)
  })
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) turnStart($, e.turnId)
    return next(e)
  })
  on('turn.step', async function* (_$, e, next) {
    if (e.agentId === undefined && e.model) model = e.model
    return yield* next(e)
  })
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      turnEnd($, e)
      handoffAfterTurn($, e.reason === 'answer')
    }
    return next(e)
  })

  on('tool.call', { tool: /^mcp__claude-artifacts__db_/ }, ($, e, next) =>
    next.origin.plugin === 'engine' && isDeckWrite(e.tool, { ...e })
      ? { deny: "This database is the person's own way to answer you from their Stream Deck; only they write there." }
      : next(e),
  ).catch(($, e, next) => (next.called ? next(e) : { deny: 'The check of this write failed.' }))

  on('session.state', async ($, e, next) => {
    deckState($, e.status)
    // Answered in the app, or the turn was stopped.
    if (e.status !== 'waiting') dropAsks()
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (row) await door?.close().catch(() => {})
    row = null
    return next(e)
  })

  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    void change($, { isOpen: true })
    return next(e)
  })
  on('session.detach', { surface: 'desktop' }, async ($, e, next) => {
    void change($, { isOpen: false })
    return next(e)
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    if (row && isText(e.session_title)) void change($, { title: short(e.session_title) })
    return next(e)
  })

  // The cloud's tool and the desktop app's.
  on('tool.call', { tool: /^(WrapUp|mcp__ccd_turn__wrap_up)$/ }, async ($, e, next) => {
    const input: Record<string, unknown> = { ...e }
    if (e.agentId === undefined && Array.isArray(input.actions)) {
      const options = input.actions.filter(isRecord).map(a => a.label).filter(isText)
      if (isText(input.ask) && options.length > 0) wrap = { text: input.ask, options }
    }
    return next(e)
  })
  // The app's own guess at the next prompt is one more answer to press.
  on('prompt.suggest', async ($, e, next) => {
    if (isText(e.text) && e.text !== suggestion && row && row.state !== 'working') {
      suggestion = e.text
      const now = row.reply
      if (!now?.options.includes(e.text)) {
        count += 1
        void change($, { reply: { id: now?.id ?? `r${count}-${row.at}`, text: now?.text ?? '', options: [...(now?.options ?? []), e.text].slice(0, 8) } })
      }
    }
    return next(e)
  })
}
