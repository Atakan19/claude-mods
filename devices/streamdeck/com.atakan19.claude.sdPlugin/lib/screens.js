// What the 15 keys show and do, from what the chats say and where the person stands. No I/O in here.
import { blank, C, gauge, key, strip } from './draw.js'

export const COLUMNS = 5
export const ROWS = 3
// "(Recommended)" at a choice's end is a mark on the key, not words.
const HINT = /\s*\((recommended|empfohlen)\)\s*$/i
const choice = (label, look = {}) => key(label.replace(HINT, ''), { ...look, ...(HINT.test(label) ? { dot: C.coral } : {}) })
const nothing = () => ({ image: blank() })
const RANK = { waiting: 0, working: 1, failed: 2, done: 3, idle: 4 }

export const freshView = () => ({ dismissed: new Set(), focus: null, target: null, page: 0, picks: [], step: 0, chosen: [], optionPage: 0, sent: null })

// Everything that waits for the person, the oldest first; the app's own dialog last, it may be one of these.
export function pendingOf(chats, view, appButtons = []) {
  const byAge = [...chats].sort((a, b) => a.at - b.at)
  const asks = byAge.flatMap(chat => chat.asks.map(ask => ({ id: ask.id, kind: ask.kind, chat, ask })))
  const inApp = byAge.filter(c => c.state === 'waiting' && c.asks.length === 0).map(chat => ({ id: `app-${chat.id}-${chat.at}`, kind: 'app', chat }))
  const replies = byAge.filter(c => c.reply && c.reply.text && c.state === 'done').map(chat => ({ id: chat.reply.id + chat.id, kind: 'reply', chat, reply: chat.reply }))
  const seen = appButtons.length > 0 && asks.length === 0 ? [{ id: `seen-${appButtons.join('|')}`, kind: 'seen', buttons: appButtons }] : []
  return [...asks, ...seen, ...(seen.length > 0 ? [] : inApp), ...replies].filter(p => !view.dismissed.has(p.id))
}
export const currentOf = (pending, view) => pending.find(p => p.id === view.focus) ?? pending[0] ?? null

// The chat the prompts and Stop go to: the one chosen, else the open one, else the last that moved.
export function targetOf(chats, view) {
  return chats.find(c => c.id === view.target) ?? [...chats].sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.at - a.at)[0] ?? null
}

const lay = (rows, screen) => ({ screen, keys: rows.flat().map(k => k ?? nothing()) })
const pad = keys => Array.from({ length: COLUMNS }, (_, i) => keys[i] ?? null)
const row = (images, action) => images.map(image => ({ image, action }))

function status(view, item, w, action, label, look) {
  if (view.sent?.id !== item.id) return { image: key(label, look), action }
  return { image: key(view.sent.isLost ? w.lost : w.sent, { ...look, icon: view.sent.isLost ? 'cross' : 'check' }), ...(view.sent.isLost ? { action } : {}) }
}

function permission(item, view, w, rest) {
  const { chat, ask } = item
  const who = ask.by ? `${chat.title} · ${ask.by}` : chat.title
  const top = strip(ask.explain ? `${who}: ${ask.explain}` : w.wants(who, ask.tool), COLUMNS, { page: view.page })
  const code = strip(ask.text, COLUMNS, { isMono: true, page: view.page, bg: C.card })
  const turn = Math.max(top.pages, code.pages) > 1 ? { do: 'page' } : undefined
  const send = value => ({ do: 'answer', chat: chat.id, id: item.id, value })
  return lay(
    [
      row(top.keys, turn),
      row(code.keys, turn),
      [
        status(view, item, w, send('deny'), w.deny, { icon: 'cross', bg: C.deny }),
        ask.canAlways ? { image: key(w.always, {}), action: send('always') } : null,
        rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } },
        { image: key(w.app, { icon: 'window', isDim: true }), action: { do: 'app' } },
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
  const count = ask.questions.length > 1 ? ` (${step + 1}/${ask.questions.length})` : ''
  const held = view.held !== undefined ? q.options[view.held] : undefined
  const text = held ? `${held.label}: ${held.description ?? ''}` : `${chat.title}${count}: ${q.question}${q.isMulti ? ` (${w.several})` : ''}`
  const top = strip(text, COLUMNS, { page: view.page, ...(held ? { bg: C.card } : {}) })
  const isSent = view.sent?.id === item.id && !view.sent.isLost
  const make = (o, i) => ({
    image: choice(o.label, { isOn: view.chosen.includes(o.label), bg: isSent ? C.bg : C.card }),
    ...(isSent ? {} : { action: { do: 'pick', id: item.id, chat: chat.id, label: o.label, isMulti: q.isMulti === true, count: ask.questions.length }, hold: o.description ? { do: 'explain', index: i } : undefined }),
  })
  return lay(
    [
      row(top.keys, top.pages > 1 ? { do: 'page' } : undefined),
      optionKeys(q.options, view, w, make),
      [
        rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } },
        step > 0 ? { image: key(w.back, { icon: 'left' }), action: { do: 'back' } } : null,
        null,
        { image: key(w.app, { icon: 'window', isDim: true }), action: { do: 'app' } },
        q.isMulti || view.sent?.id === item.id ? status(view, item, w, view.chosen.length > 0 ? { do: 'picked', id: item.id, chat: chat.id, count: ask.questions.length } : undefined, w.done, { icon: 'check', bg: view.chosen.length > 0 || !q.isMulti ? C.allow : C.card }) : null,
      ],
    ],
    `${item.id}/${step}`,
  )
}

function reply(item, view, w, rest) {
  const { chat, reply } = item
  const top = strip(`${chat.title}: ${reply.text}`, COLUMNS, { page: view.page })
  const isSent = view.sent?.id === item.id && !view.sent.isLost
  const make = o => ({ image: choice(o, { bg: isSent ? C.bg : C.card }), ...(isSent ? {} : { action: { do: 'prompt', chat: chat.id, text: o, replyId: reply.id, id: item.id } }) })
  return lay(
    [
      row(top.keys, top.pages > 1 ? { do: 'page' } : undefined),
      optionKeys(reply.options, view, w, make),
      [
        rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } },
        null,
        null,
        { image: key(w.app, { icon: 'window', isDim: true }), action: { do: 'app' } },
        view.sent?.id === item.id ? status(view, item, w, undefined, '', { bg: C.allow }) : null,
      ],
    ],
    item.id,
  )
}

// Asked in the app's own dialog alone: here is the way there, and its buttons where the window shows them.
function app(item, view, w, rest) {
  const top = strip(item.kind === 'seen' ? w.seen : w.inApp(item.chat.title), COLUMNS, { page: view.page })
  const make = label => ({ image: key(label, { bg: /^(deny|reject|don.t|no\b|ablehnen|nein|nicht)/i.test(label) ? C.deny : C.card }), action: { do: 'click', id: item.id, label } })
  return lay(
    [
      row(top.keys, top.pages > 1 ? { do: 'page' } : undefined),
      item.kind === 'seen' ? optionKeys(item.buttons, view, w, make) : pad([]),
      [rest > 0 ? { image: key(w.more(rest), { dot: C.wait }), action: { do: 'next' } } : { image: key(w.later, { isDim: true }), action: { do: 'dismiss', id: item.id } }, null, null, { image: key(w.app, { icon: 'window', bg: C.coral }), action: { do: 'app' } }, null],
    ],
    item.id,
  )
}

const LOOK = { waiting: C.wait, working: C.work, failed: C.failed, done: C.done, idle: C.line }
function home(chats, view, w, { prompts, hasWindow }) {
  const target = targetOf(chats, view)
  // The tiles keep their places while states change, except that whoever waits comes first.
  const shown = [...chats].sort((a, b) => Number(RANK[a.state] !== 0) - Number(RANK[b.state] !== 0) || Number(b.isOpen) - Number(a.isOpen) || (a.id < b.id ? -1 : 1)).slice(0, COLUMNS - 1)
  const said = { waiting: w.waiting, working: w.working, failed: w.failed, done: w.finished, idle: w.idle }
  const tiles = shown.map(c => ({ image: key(c.title, { dot: LOOK[c.state], note: said[c.state], isOn: c.id === target?.id }), action: { do: 'target', chat: c.id } }))
  if (tiles.length === 0) tiles.push({ image: key(w.none, { isDim: true, bg: C.bg }) })
  const usage = target?.usage
  const meters = usage ? [{ name: w.context, percent: usage.context }, ...(usage.fiveHour === undefined ? [] : [{ name: w.fiveHour, percent: usage.fiveHour }]), ...(usage.sevenDay === undefined ? [] : [{ name: w.sevenDay, percent: usage.sevenDay }])] : []
  const first = pad(tiles)
  first[COLUMNS - 1] = meters.length > 0 ? { image: gauge(meters) } : null

  // What Claude suggests for the chosen chat stands where the person's own prompts are.
  const offered = target?.state === 'done' && target.reply ? target.reply.options.slice(0, 4).map(o => ({ image: key(o, { dot: C.coral }), action: { do: 'prompt', chat: target.id, text: o, replyId: target.reply.id, id: `h${target.reply.id}` } })) : null
  const own = prompts.slice(0, 4).map(p => ({ image: key(p.name, { isDim: !target }), ...(target ? { action: { do: 'prompt', chat: target.id, text: p.text, id: `p${p.name}` } } : {}) }))
  const second = pad(offered ?? own)
  const isBusy = target?.state === 'working'
  second[COLUMNS - 1] = { image: key(w.stop, { icon: 'stop', bg: isBusy ? C.deny : C.card, isDim: !isBusy }), ...(isBusy ? { action: { do: 'stop', chat: target.id } } : {}) }

  const third = [
    { image: key(w.leave, { icon: 'left', isDim: true }), action: { do: 'leave' } },
    ...(hasWindow
      ? [
          { image: key(w.up, { icon: 'up' }), action: { do: 'window', command: 'prev' } },
          { image: key(w.down, { icon: 'down' }), action: { do: 'window', command: 'next' } },
          { image: key(w.dictate, { icon: 'mic' }), action: { do: 'window', command: 'toggle' } },
          { image: key(w.send, { icon: 'send', bg: C.coral }), action: { do: 'window', command: 'send' } },
        ]
      : [null, null, null, { image: key(w.app, { icon: 'window' }), action: { do: 'app' } }]),
  ]
  return lay([first, second, third], 'home')
}

const DRAW = { permission, question, reply, app, seen: app }
export function draw({ chats, view, w, prompts = [], hasWindow = false, appButtons = [] }) {
  const pending = pendingOf(chats, view, appButtons)
  const item = currentOf(pending, view)
  return item ? DRAW[item.kind](item, view, w, pending.length - 1) : home(chats, view, w, { prompts, hasWindow })
}

// One key for any other profile: how Claude is doing, and the way to the Claude profile.
export function statusKey({ chats, view, w, appButtons = [], isLit = true }) {
  const pending = pendingOf(chats, view, appButtons).length
  if (pending > 0) return key('Claude', { bg: isLit ? C.wait : C.card, color: isLit ? '#1b1a18' : C.text, note: undefined, dot: isLit ? '#1b1a18' : C.wait })
  const state = ['working', 'failed', 'done'].find(s => chats.some(c => c.state === s)) ?? 'idle'
  return key('Claude', { dot: LOOK[state], note: { working: w.working, failed: w.failed, done: w.finished, idle: w.idle }[state] })
}
