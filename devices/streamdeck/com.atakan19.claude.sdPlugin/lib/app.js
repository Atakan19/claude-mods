// The plugin's mind: takes the Stream Deck's events and the chats, draws the keys, sends the answers.
import { toImage } from './draw.js'
import { COLUMNS, currentOf, draw, freshView, pendingOf, ROWS, statusKey } from './screens.js'
import { words } from './words.js'

const KEY = 'com.atakan19.claude.key'
const STATUS = 'com.atakan19.claude.status'
export const PROFILE = 'profiles/Claude'
// The Stream Deck with 5 × 3 keys.
const DEVICE_TYPE = 0
// New keys under a finger already on its way: a press counts only once they stood still.
const ARM_MS = 600
const HOLD_MS = 500
const LOST_MS = 5_000
// Claude often asks again right after an answer: the profile stays that long.
const RETURN_MS = 2_500

export function createApp({ emit, uuid, lang, look, order, config, helper, now = Date.now }) {
  const w = words(lang)
  const keys = new Map()
  const badges = new Set()
  const decks = new Map()
  let view = freshView()
  let chats = []
  let appButtons = []
  let shown = { screen: '', keys: [] }
  let since = 0
  let known = null
  let returnAt = null
  let down = null
  const images = new Map()

  const index = c => c.row * COLUMNS + c.column
  const paint = (context, source) => {
    if (images.get(context) === source) return
    images.set(context, source)
    emit({ event: 'setImage', context, payload: { image: toImage(source), target: 0 } })
  }

  function render() {
    const next = draw({ chats, view, w, prompts: config().prompts, hasWindow: helper.hasWindow(), appButtons })
    if (next.screen !== shown.screen) since = now()
    shown = next
    for (const [context, c] of keys) paint(context, shown.keys[index(c)]?.image ?? '')
    if (badges.size > 0) {
      const badge = statusKey({ chats, view, w, appButtons, isLit: Math.floor(now() / 600) % 2 === 0 })
      for (const context of badges) paint(context, badge)
    }
  }

  // A question of its own starts at its first step, with nothing chosen.
  function focus(id) {
    if (view.focus === id) return
    view = { ...view, focus: id, page: 0, picks: [], step: 0, chosen: [], optionPage: 0, held: undefined, sent: null }
  }

  const go = (device, profile) => emit({ event: 'switchToProfile', context: uuid, device, payload: profile ? { profile } : {} })
  const isOnProfile = device => [...keys.values()].some(c => c.device === device)

  function follow(pending) {
    const ids = new Set(pending.map(p => p.id))
    const isNew = known !== null && pending.some(p => !known.has(p.id))
    known = ids
    if (isNew) returnAt = null
    for (const [device, deck] of decks) {
      if (deck.type !== DEVICE_TYPE) continue
      if (isNew && config().autoSwitch && !isOnProfile(device)) {
        deck.isOurs = true
        go(device, PROFILE)
      }
    }
    // Back to where the person was, once nothing waits any more.
    if (pending.length > 0) returnAt = null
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
    const pending = pendingOf(chats, view, appButtons)
    if (view.sent) {
      const isThere = pending.some(p => p.id === view.sent.id)
      if (!isThere) view = { ...view, sent: null }
      else if (!view.sent.isLost && now() - view.sent.at > LOST_MS) view = { ...view, sent: { ...view.sent, isLost: true }, picks: [], step: 0, chosen: [] }
    }
    focus(currentOf(pending, view)?.id ?? null)
    follow(pending)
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
    target: a => (view = { ...view, target: a.chat }),
    dismiss: a => view.dismissed.add(a.id),
    next: () => {
      const pending = pendingOf(chats, view, appButtons)
      const at = pending.findIndex(p => p.id === view.focus)
      focus(pending[(at + 1) % pending.length]?.id ?? null)
    },
    leave: (_, device) => leave(device),
    app: () => helper.show(),
    click: a => {
      helper.click(a.label)
      view.dismissed.add(a.id)
    },
    window: a => helper.window(a.command),
  }

  function run(slot, device, context) {
    if (!slot?.action) return
    try {
      DO[slot.action.do](slot.action, device)
      if (['prompt', 'stop', 'window'].includes(slot.action.do)) emit({ event: 'showOk', context })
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
      if (m.action === STATUS) badges.add(m.context)
      else if (m.action === KEY && m.payload.coordinates) keys.set(m.context, { ...m.payload.coordinates, device: m.device })
      since = now()
      render()
    },
    willDisappear: m => {
      keys.delete(m.context)
      badges.delete(m.context)
      images.delete(m.context)
      // Left by hand: nothing to bring back.
      const deck = decks.get(m.device)
      if (deck?.isOurs && !isOnProfile(m.device)) deck.isOurs = false
    },
    keyDown: m => {
      if (badges.has(m.context)) return go(m.device, PROFILE)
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
    onAppButtons: list => {
      appButtons = list
      tick()
    },
    tick,
    size: COLUMNS * ROWS,
  }
}
