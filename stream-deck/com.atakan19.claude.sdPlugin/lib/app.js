// The plugin's mind: takes the Stream Deck's events and the chats, draws the keys, sends the answers.
import { toImage } from './draw.js'
import { claudeKey, COLUMNS, draw, everything, freshView, handoffKey, isAsk, limitsKey, pendingOf, ROWS } from './screens.js'
import { words } from './words.js'

const KEY = 'com.atakan19.claude.key'
// The keys for any other profile.
const SINGLE = { 'com.atakan19.claude.status': claudeKey, 'com.atakan19.claude.limits': limitsKey, 'com.atakan19.claude.handoff': handoffKey }
export const PROFILE = 'profiles/Claude'
// The Stream Deck with 5 × 3 keys.
const DEVICE_TYPE = 0
// New keys under a finger already on its way: a press counts only once they stood still.
const ARM_MS = 600
const HOLD_MS = 500
const LOST_MS = 5_000
const LOST_CLOUD_MS = 12_000
// Claude often asks again right after an answer: the profile stays that long.
const RETURN_MS = 2_500
const BLINK_MS = 600
// Handoff wants a second press: not the bounce of the first, and not much later.
const BOUNCE_MS = 400
const CONFIRM_MS = 4_000

export function createApp({ emit, uuid, lang, look, order, config, helper, cloud = () => null, now = Date.now }) {
  const w = words(lang)
  const keys = new Map()
  const singles = new Map()
  const decks = new Map()
  let view = freshView()
  let chats = []
  let shown = { screen: '', keys: [] }
  let since = 0
  let known = null
  // The limits are the account's: the last ones any chat told count, also once it is gone.
  let limits = null
  let returnAt = null
  let down = null
  const images = new Map()

  const index = c => c.row * COLUMNS + c.column
  const paint = (context, source) => {
    if (images.get(context) === source) return
    images.set(context, source)
    emit({ event: 'setImage', context, payload: { image: toImage(source), target: 0 } })
  }

  const seen = () => ({ chats, view, w, limits, isLit: Math.floor(now() / BLINK_MS) % 2 === 0 })
  function render() {
    const next = draw({ ...seen(), prompts: config().prompts, hasWindow: helper.hasWindow(), cloud: cloud() })
    if (next.screen !== shown.screen) since = now()
    shown = next
    for (const [context, c] of keys) paint(context, shown.keys[index(c)]?.image ?? '')
    for (const [context, make] of singles) paint(context, make(seen()).image)
  }

  // A question of its own starts at its first step, with nothing chosen.
  function focus(id) {
    view = { ...view, place: id === null ? 'home' : 'detail' }
    if (view.focus === id) return
    view = { ...view, focus: id, page: 0, picks: [], step: 0, chosen: [], optionPage: 0, held: undefined, sent: null }
  }

  const go = (device, profile) => emit({ event: 'switchToProfile', context: uuid, device, payload: profile ? { profile } : {} })
  const isOnProfile = device => [...keys.values()].some(c => c.device === device)

  function follow() {
    const asks = pendingOf(chats, view).filter(isAsk)
    const fresh = known === null ? undefined : asks.find(p => !known.has(p.id))
    known = new Set(asks.map(p => p.id))
    // Only where the person wants it: otherwise the Claude key blinks, and a press on it opens the ask.
    if (fresh && config().autoSwitch) {
      if (view.place !== 'detail') focus(fresh.id)
      for (const [device, deck] of decks) {
        if (deck.type !== DEVICE_TYPE || isOnProfile(device)) continue
        deck.isOurs = true
        go(device, PROFILE)
      }
    }
    // Back to where the person was, once it is answered.
    if (view.place !== 'home') returnAt = null
    else if (returnAt === null && [...decks.values()].some(d => d.isOurs)) returnAt = now() + RETURN_MS
    if (returnAt !== null && now() >= returnAt) {
      returnAt = null
      for (const [device, deck] of decks) if (deck.isOurs) leave(device)
    }
  }
  function leave(device) {
    const deck = decks.get(device)
    if (deck) deck.isOurs = false
    go(device)
  }

  function tick() {
    chats = look()
    const all = everything(chats)
    const told = chats.filter(c => c.usage?.fiveHour !== undefined).sort((a, b) => (b.savedAt ?? b.beat) - (a.savedAt ?? a.beat))[0]
    if (told) limits = told.usage
    if (view.confirm && now() - view.confirm.at > CONFIRM_MS) view = { ...view, confirm: null }
    if (view.sent) {
      const item = all.find(p => p.id === view.sent.id)
      if (!item) view = { ...view, sent: null }
      else if (!view.sent.isLost && now() - view.sent.at > (item.chat.cloud ? LOST_CLOUD_MS : LOST_MS)) view = { ...view, sent: { ...view.sent, isLost: true }, picks: [], step: 0, chosen: [] }
    }
    // Answered: the next one that waits, else home.
    if (view.place === 'detail' && !all.some(p => p.id === view.focus)) focus(pendingOf(chats, view).find(isAsk)?.id ?? null)
    follow()
    render()
  }

  const sent = id => (view = { ...view, sent: { id, at: now(), isLost: false } })
  function answerStep(a, value) {
    const picks = [...view.picks, value]
    if (picks.length < a.count) view = { ...view, picks, step: view.step + 1, chosen: [], optionPage: 0, page: 0 }
    else {
      order(a.chat, { askId: a.id, value: JSON.stringify(picks) })
      sent(a.id)
    }
  }

  const DO = {
    page: () => (view = { ...view, page: view.page + 1 }),
    chats: () => (view = { ...view, chatPage: view.chatPage + 1 }),
    options: () => (view = { ...view, optionPage: view.optionPage + 1 }),
    answer: a => {
      order(a.chat, { askId: a.id, value: a.value })
      sent(a.id)
    },
    pick: a => {
      if (!a.isMulti) return answerStep(a, a.label)
      view = { ...view, chosen: view.chosen.includes(a.label) ? view.chosen.filter(l => l !== a.label) : [...view.chosen, a.label] }
    },
    picked: a => answerStep(a, view.chosen),
    back: () => (view = { ...view, step: view.step - 1, picks: view.picks.slice(0, -1), chosen: [], optionPage: 0, page: 0 }),
    prompt: a => {
      order(a.chat, { do: 'prompt', text: a.text, ...(a.replyId ? { replyId: a.replyId } : {}) })
      sent(a.id)
    },
    stop: a => order(a.chat, { do: 'stop' }),
    open: (_, device) => {
      const item = pendingOf(chats, view)[0]
      if (item) focus(item.id)
      else view = { ...view, place: 'sessions', chatPage: 0 }
      if (isOnProfile(device)) return
      const deck = decks.get(device)
      if (deck) deck.isOurs = item !== undefined
      go(device, PROFILE)
    },
    sessions: () => (view = { ...view, place: 'sessions', chatPage: 0 }),
    home: () => focus(null),
    target: a => {
      const item = everything(chats).find(p => p.chat.id === a.chat)
      view = { ...view, target: a.chat }
      if (item) view.dismissed.delete(item.id)
      focus(item?.id ?? null)
    },
    handoff: a => {
      if (view.confirm?.chat !== a.chat) return (view = { ...view, confirm: { chat: a.chat, at: now() } })
      if (now() - view.confirm.at < BOUNCE_MS) return
      view = { ...view, confirm: null }
      order(a.chat, { do: 'handoff' })
      return true
    },
    dismiss: a => {
      view.dismissed.add(a.id)
      focus(pendingOf(chats, view).find(isAsk)?.id ?? null)
    },
    next: () => {
      const pending = pendingOf(chats, view)
      const at = pending.findIndex(p => p.id === view.focus)
      focus(pending[(at + 1) % pending.length]?.id ?? null)
    },
    leave: (_, device) => leave(device),
    app: a => helper.show(a.chat),
    cloud: () => helper.openCloud(),
    window: a => helper.window(a.command),
  }

  function run(slot, device, context) {
    if (!slot?.action) return
    // At work on the start page: the person stays.
    const deck = decks.get(device)
    if (deck && view.place !== 'detail' && isOnProfile(device)) deck.isOurs = false
    try {
      const isSent = DO[slot.action.do](slot.action, device) === true
      if (isSent || ['prompt', 'stop', 'window'].includes(slot.action.do)) emit({ event: 'showOk', context })
    } catch {
      emit({ event: 'showAlert', context })
    }
    tick()
  }

  const ON = {
    deviceDidConnect: m => decks.set(m.device, { type: m.deviceInfo?.type, isOurs: false }),
    deviceDidDisconnect: m => decks.delete(m.device),
    willAppear: m => {
      images.delete(m.context)
      if (SINGLE[m.action]) singles.set(m.context, SINGLE[m.action])
      else if (m.action === KEY && m.payload.coordinates) keys.set(m.context, { ...m.payload.coordinates, device: m.device })
      since = now()
      render()
    },
    willDisappear: m => {
      keys.delete(m.context)
      singles.delete(m.context)
      images.delete(m.context)
      // Left by hand: nothing to bring back.
      const deck = decks.get(m.device)
      if (deck?.isOurs && !isOnProfile(m.device)) deck.isOurs = false
    },
    keyDown: m => {
      const single = singles.get(m.context)
      if (single) return run(single(seen()), m.device, m.context)
      const c = keys.get(m.context)
      if (!c || now() - since < ARM_MS) return
      const slot = shown.keys[index(c)]
      down = { context: m.context, slot, screen: shown.screen, at: now(), timer: null }
      // What a choice means is read while it is held; letting go then chooses nothing.
      if (slot?.hold) {
        down.timer = setTimeout(() => {
          view = { ...view, held: slot.hold.index, page: 0 }
          render()
        }, HOLD_MS)
      }
    },
    keyUp: m => {
      const press = down
      down = null
      if (!press || press.context !== m.context) return
      clearTimeout(press.timer)
      if (view.held !== undefined) {
        view = { ...view, held: undefined }
        return render()
      }
      // The keys changed under the finger: the press was meant for what stood there before.
      if (press.screen !== shown.screen) return
      run(press.slot, m.device, m.context)
    },
  }

  return {
    start: info => {
      for (const d of info.devices ?? []) decks.set(d.id, { type: d.type, isOurs: false })
    },
    onMessage: m => ON[m.event]?.(m),
    tick,
    size: COLUMNS * ROWS,
  }
}
