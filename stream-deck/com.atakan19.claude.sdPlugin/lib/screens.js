// What the 15 keys show and do, from what the chats say and where the person stands. No I/O in here.
import { blank, C, claude, gauge, key, strip } from './draw.js'

export const COLUMNS = 5
export const ROWS = 3
// "(Recommended)" at a choice's end is a mark on the key, not words.
const HINT = /\s*\((recommended|empfohlen)\)\s*$/i
const choice = (label, look = {}) => key(label.replace(HINT, ''), { ...look, ...(HINT.test(label) ? { dot: C.coral } : {}) })
const nothing = () => ({ image: blank() })

export const freshView = () => ({ place: 'home', dismissed: new Set(), focus: null, target: null, page: 0, picks: [], step: 0, chosen: [], optionPage: 0, chatPage: 0, sent: null, confirm: null })

// A chat asleep hears no answer from here: what it asks is opened in the app.
// Everything that waits for the person: asks first, then answers Claude suggests, each the oldest first.
export function everything(chats) {
  const byAge = [...chats].sort((a, b) => a.at - b.at)
  const asks = byAge.flatMap(chat => chat.asks.map(ask => ({ id: ask.id, kind: chat.isAsleep ? 'app' : ask.kind, chat, ask })))
  const inApp = byAge.filter(c => c.state === 'waiting' && c.asks.length === 0).map(chat => ({ id: `app-${chat.id}-${chat.at}`, kind: 'app', chat }))
  const replies = byAge.filter(c => c.reply && c.reply.text && c.state === 'done' && !c.isAsleep).map(chat => ({ id: chat.reply.id + chat.id, kind: 'reply', chat, reply: chat.reply }))
  return [...asks, ...inApp, ...replies]
}
// Without what was put off for later: that stays at its chat, among all of them.
export const pendingOf = (chats, view) => everything(chats).filter(p => !view.dismissed.has(p.id))
export const isAsk = item => item.kind !== 'reply'

// The chat the prompts and Stop go to: the one chosen, else the open one, else the last that moved.
export function targetOf(chats, view) {
  return chats.find(c => c.id === view.target) ?? [...chats].sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.at - a.at)[0] ?? null
}

const lay = (rows, screen) => ({ screen, keys: rows.flat().map(k => k ?? nothing()) })
const pad = keys => Array.from({ length: COLUMNS }, (_, i) => keys[i] ?? null)
// Whose words these are, on a key of its own.
const whose = chat => ({ image: key(chat.title, { dot: C.wait, bg: C.bg, isTitle: true }) })
// The words over a whole row, or beside that key where the last row has no room for it.
const spoken = (text, look) => {
  const words = strip(text, COLUMNS, look)
  return row(words.keys, words.pages > 1 ? { do: 'page' } : undefined)
}
const said = (chat, text, look, turn) => {
  const words = strip(text, COLUMNS - 1, look)
  const action = turn || words.pages > 1 ? { do: 'page' } : undefined
  return { pages: words.pages, keys: [{ ...whose(chat), action }, ...row(words.keys, action)] }
}
const row = (images, action) => images.map(image => ({ image, action }))

function status(view, item, w, action, label, look) {
  if (view.sent?.id !== item.id) return { image: key(label, look), action }
  return { image: key(view.sent.isLost ? w.lost : w.sent, { ...look, icon: view.sent.isLost ? 'cross' : 'check' }), ...(view.sent.isLost ? { action } : {}) }
}

function permission(item, view, w, rest) {
  const { chat, ask } = item
  const code = strip(ask.text, COLUMNS, { isMono: true, page: view.page, bg: C.card })
  const turn = code.pages > 1 ? { do: 'page' } : undefined
  const top = said(chat, `${ask.by ? `${ask.by}: ` : ''}${ask.explain ?? w.wants(ask.tool)}`, { page: view.page }, turn)
  const send = value => ({ do: 'answer', chat: chat.id, id: item.id, value })
  return lay(
    [
      top.keys,
      row(code.keys, turn ?? (top.pages > 1 ? { do: 'page' } : undefined)),
      [
        status(view, item, w, send('deny'), w.deny, { icon: 'cross', bg: C.deny }),
        ask.canAlways ? { image: key(w.always, {}), action: send('always') } : null,
        rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } },
        { image: key(w.open, { icon: 'window', isDim: true }), action: { do: 'app', chat: chat.id } },
        status(view, item, w, send('allow'), w.allow, { icon: 'check', bg: C.allow }),
      ],
    ],
    `${item.id}`,
  )
}

// Choices on the middle row; past five, four at a time and a key for the rest.
function optionKeys(options, view, w, make) {
  if (options.length <= COLUMNS) return pad(options.map(make))
  const per = COLUMNS - 1
  const pages = Math.ceil(options.length / per)
  const at = view.optionPage % pages
  const keys = pad(options.slice(at * per, (at + 1) * per).map((o, i) => make(o, at * per + i)))
  keys[per] = { image: key(w.next, { note: `${at + 1}/${pages}`, isDim: true }), action: { do: 'options' } }
  return keys
}

function question(item, view, w, rest) {
  const { chat, ask } = item
  const step = Math.min(view.step, ask.questions.length - 1)
  const q = ask.questions[step]
  const count = ask.questions.length > 1 ? `${step + 1}/${ask.questions.length} ` : ''
  const held = view.held !== undefined ? q.options[view.held] : undefined
  const text = held ? `${held.label}: ${held.description ?? ''}` : `${count}${q.question}${q.isMulti ? ` (${w.several})` : ''}`
  const top = spoken(text, { page: view.page, ...(held ? { bg: C.card } : {}) })
  const isSent = view.sent?.id === item.id && !view.sent.isLost
  const make = (o, i) => ({
    image: choice(o.label, { isOn: view.chosen.includes(o.label), bg: isSent ? C.bg : C.card }),
    ...(isSent ? {} : { action: { do: 'pick', id: item.id, chat: chat.id, label: o.label, isMulti: q.isMulti === true, count: ask.questions.length }, hold: o.description ? { do: 'explain', index: i } : undefined }),
  })
  return lay(
    [
      top,
      optionKeys(q.options, view, w, make),
      [
        rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } },
        step > 0 ? { image: key(w.back, { icon: 'left' }), action: { do: 'back' } } : null,
        whose(chat),
        { image: key(w.open, { icon: 'window', isDim: true }), action: { do: 'app', chat: chat.id } },
        q.isMulti || view.sent?.id === item.id ? status(view, item, w, view.chosen.length > 0 ? { do: 'picked', id: item.id, chat: chat.id, count: ask.questions.length } : undefined, w.done, { icon: 'check', bg: view.chosen.length > 0 || !q.isMulti ? C.allow : C.card }) : null,
      ],
    ],
    `${item.id}/${step}`,
  )
}

function reply(item, view, w, rest) {
  const { chat, reply } = item
  const top = spoken(reply.text, { page: view.page })
  const isSent = view.sent?.id === item.id && !view.sent.isLost
  const make = o => ({ image: choice(o, { bg: isSent ? C.bg : C.card }), ...(isSent ? {} : { action: { do: 'prompt', chat: chat.id, text: o, replyId: reply.id, id: item.id } }) })
  return lay(
    [
      top,
      optionKeys(reply.options, view, w, make),
      [
        rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } },
        null,
        whose(chat),
        { image: key(w.open, { icon: 'window', isDim: true }), action: { do: 'app', chat: chat.id } },
        view.sent?.id === item.id ? status(view, item, w, undefined, '', { bg: C.allow }) : null,
      ],
    ],
    item.id,
  )
}

// Asked in the app's own dialog alone: here is the way there.
function app(item, view, w, rest) {
  const { chat, ask } = item
  const code = ask?.text ? strip(ask.text, COLUMNS, { isMono: ask.kind === 'permission', page: view.page, bg: C.card }) : null
  const top = said(chat, chat.isAsleep ? w.asleepAsk : w.inApp, { page: view.page })
  return lay(
    [
      top.keys,
      code ? row(code.keys, code.pages > 1 ? { do: 'page' } : undefined) : pad([]),
      [rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } }, null, null, { image: key(w.open, { icon: 'window', bg: C.coral }), action: { do: 'app', chat: chat.id } }, null],
    ],
    item.id,
  )
}

const LOOK = { waiting: C.wait, working: C.work, failed: C.failed, done: C.done, idle: C.line }
const label = (state, w) => ({ waiting: w.waiting, working: w.working, failed: w.failed, done: w.finished, idle: w.idle })[state]
const tile = (chat, w, look) => key(chat.title, { isTitle: true, dot: LOOK[chat.state], note: chat.isAsleep && chat.state !== 'waiting' ? w.asleep : label(chat.state, w), ...look })
const cloudKey = w => ({ image: key(w.cloudOff, { dot: C.failed, note: w.start }), action: { do: 'cloud' } })

// These three also stand alone on any other profile.
export function claudeKey({ chats, view, w, isLit = true }) {
  const pending = pendingOf(chats, view)
  const asks = pending.filter(isAsk).length
  const count = chats.filter(c => c.state === 'working' || c.state === 'waiting').length
  const note = asks > 0 ? w.asks(asks) : pending.length > 0 ? w.reply : ''
  return { image: claude({ count, note, isAlert: asks > 0 && isLit }), action: { do: 'open' } }
}
export function limitsKey({ limits, w }) {
  const rows = [{ name: w.fiveHour, percent: limits?.fiveHour }, { name: w.sevenDay, percent: limits?.sevenDay }].filter(r => r.percent !== undefined)
  return { image: rows.length > 0 ? gauge(rows) : key(w.limits, { note: w.unknown, isDim: true }) }
}
// It clears the chat once the note is saved, so it asks back; bright once the chat is large enough for it.
export function handoffKey({ chats, view, w }) {
  const chat = targetOf(chats, view)
  const canRun = chat?.handoffAt > 0 && !chat.isAsleep && chat.state !== 'working' && chat.state !== 'waiting'
  if (canRun && view.confirm?.chat === chat.id) return { image: key(w.sure, { bg: C.coral, note: undefined }), action: { do: 'handoff', chat: chat.id } }
  const isDue = canRun && (chat.usage?.tokens ?? 0) >= chat.handoffAt
  return { image: key(w.handoff, { icon: 'handoff', isDim: !canRun, bg: isDue ? C.coral : C.card }), ...(canRun ? { action: { do: 'handoff', chat: chat.id } } : {}) }
}

function home({ chats, view, w, prompts, hasWindow, cloud, limits, isLit }) {
  const target = targetOf(chats, view)
  const used = target?.usage?.context
  const first = [
    claudeKey({ chats, view, w, isLit }),
    { image: target ? tile(target, w, { isOn: true }) : key(w.none, { isDim: true, bg: C.bg }), action: { do: 'sessions' } },
    limitsKey({ limits, w }),
    cloud === 'off' ? cloudKey(w) : used === undefined ? null : { image: gauge([{ name: w.context, percent: used }]) },
    handoffKey({ chats, view, w }),
  ]

  // What Claude suggests for the chosen chat stands where the person's own prompts are.
  const offered = target?.state === 'done' && target.reply && !target.isAsleep ? target.reply.options.slice(0, 4).map(o => ({ image: key(o, { dot: C.coral }), action: { do: 'prompt', chat: target.id, text: o, replyId: target.reply.id, id: `h${target.reply.id}` } })) : null
  const canHear = target && !target.isAsleep
  const own = prompts.slice(0, 4).map(p => ({ image: key(p.name, { isDim: !canHear }), ...(canHear ? { action: { do: 'prompt', chat: target.id, text: p.text, id: `p${p.name}` } } : {}) }))
  const second = pad(offered ?? own)
  second[COLUMNS - 1] =
    target?.state === 'working'
      ? { image: key(w.stop, { icon: 'stop', bg: C.deny }), action: { do: 'stop', chat: target.id } }
      : { image: key(w.open, { icon: 'window', isDim: !target }), ...(target ? { action: { do: 'app', chat: target.id } } : {}) }

  const third = [
    { image: key(w.leave, { icon: 'left', isDim: true }), action: { do: 'leave' } },
    ...(hasWindow
      ? [
          { image: key(w.up, { icon: 'up' }), action: { do: 'window', command: 'prev' } },
          { image: key(w.down, { icon: 'down' }), action: { do: 'window', command: 'next' } },
          { image: key(w.dictate, { icon: 'mic' }), action: { do: 'window', command: 'toggle' } },
          { image: key(w.send, { icon: 'send', bg: C.coral }), action: { do: 'window', command: 'send' } },
        ]
      : [null, null, null, { image: key(w.open, { icon: 'window' }), action: { do: 'app' } }]),
  ]
  return lay([first, second, third], 'home')
}

// Every chat, whoever waits first. A press opens what the chat waits for, or makes it the chosen one.
function sessions({ chats, view, w, cloud }) {
  const target = targetOf(chats, view)
  // The tiles keep their places while states change, except that whoever waits comes first.
  const all = [...chats].sort((a, b) => Number(a.state !== 'waiting') - Number(b.state !== 'waiting') || Number(b.isOpen) - Number(a.isOpen) || (a.id < b.id ? -1 : 1))
  const places = Array.from({ length: COLUMNS * ROWS }, (_, i) => i).filter(i => i !== COLUMNS * (ROWS - 1))
  const last = cloud === 'off' ? places.pop() : null
  const per = all.length > places.length ? places.length - 1 : places.length
  const pages = Math.max(1, Math.ceil(all.length / per))
  const at = view.chatPage % pages
  const keys = Array(COLUMNS * ROWS).fill(null)
  all.slice(at * per, (at + 1) * per).forEach((c, i) => (keys[places[i]] = { image: tile(c, w, { isOn: c.id === target?.id }), action: { do: 'target', chat: c.id } }))
  if (all.length === 0) keys[0] = { image: key(w.none, { isDim: true, bg: C.bg }) }
  if (pages > 1) keys[places.at(-1)] = { image: key(w.next, { note: `${at + 1}/${pages}`, isDim: true }), action: { do: 'chats' } }
  if (last !== null) keys[last] = cloudKey(w)
  keys[COLUMNS * (ROWS - 1)] = { image: key(w.back, { icon: 'left', isDim: true }), action: { do: 'home' } }
  return lay([keys], `sessions/${at}`)
}

const DRAW = { permission, question, reply, app }
export function draw({ chats, view, w, prompts = [], hasWindow = false, cloud = null, limits = null, isLit = true }) {
  const item = view.place === 'detail' ? everything(chats).find(p => p.id === view.focus) : undefined
  if (item) return DRAW[item.kind](item, view, w, pendingOf(chats, view).filter(p => p.id !== item.id).length)
  return view.place === 'sessions' ? sessions({ chats, view, w, cloud }) : home({ chats, view, w, prompts, hasWindow, cloud, limits, isLit })
}
