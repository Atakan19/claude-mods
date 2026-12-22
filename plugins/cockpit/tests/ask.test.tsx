import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { askLabel, askText, isAnswerable, readQuestions } from '../hooks/ask'

const usage = (tokens?: number, total = 0) => ({
  startedAt: 0,
  context: { window: 200_000, ...(tokens === undefined ? {} : { tokens, percent: Math.round(tokens / 2000) }), breakdown: { totalTokens: total, categories: [{ name: 'Messages', tokens: total, kind: 'used' }] } },
  rateLimits: [],
  cost: { usd: 0 },
})

// The engine beneath: what the parts under test ask for.
function engine(on: On, seen: ReturnType<typeof fresh>, surface = 'desktop') {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: [surface] }) as never)
  on('session.state', (_, e) => ({ status: e.status }))
  on('classic.PermissionRequest', () => ({}))
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text ?? '')
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    seen.opened.push(e.id)
    seen.tellOpened()
    return { value: { isPlaced: true } } as never
  })
  on('ui.panes', () => ({ value: seen.opened.length > seen.closed.length ? [{ id: 'cockpit', isPlaced: true }] : [] }) as never)
  on('ui.close', (_, e) => {
    seen.closed.push({ id: e.id, value: e.value })
    return { value: undefined } as never
  })
}
const fresh = () => {
  const waiting: { n: number; go: () => void }[] = []
  const opened: string[] = []
  return {
    toasts: [] as string[],
    opened,
    closed: [] as { id: string; value?: unknown }[],
    // Resolves once `n` cards were opened.
    when: (n: number) => new Promise<void>(go => (opened.length >= n ? go() : waiting.push({ n, go }))),
    tellOpened: () => waiting.filter(w => opened.length >= w.n).forEach(w => w.go()),
  }
}
const touch = { tool_name: 'Bash', tool_input: { command: 'touch a.txt', description: 'Make a file' } }

test('a card shows the whole call, and none is shown where it could not or may not answer', () => {
  expect(askText(touch.tool_input)).toBe('touch a.txt')
  expect(askText({ command: 'sleep 9', run_in_background: true })).toBe('command: sleep 9\nrun_in_background: true')
  // Hidden and reordering characters are written out.
  expect(askText({ command: 'ls \u202egpj.exe' })).toBe('ls \\u202egpj.exe')
  expect(isAnswerable('Bash', touch.tool_input, false)).toBe(true)
  expect(isAnswerable('Bash', { command: 'x'.repeat(2000) }, false)).toBe(false)
  // The person's own computer: the engine takes no mod's yes there.
  expect(isAnswerable('Bash', { command: 'ls', _host: 'pc' }, false)).toBe(false)
  expect(isAnswerable('PowerShell', { command: 'ls' }, false)).toBe(false)
  expect(isAnswerable('PowerShell', { command: 'ls' }, true)).toBe(true)
  for (const tool of ['AskUserQuestion', 'ExitPlanMode', 'mcp__claude-code-remote__request_computer_folder']) expect(isAnswerable(tool, {}, true)).toBe(false)
  expect(askLabel('Bash', touch.tool_input)).toBe('Bash (Make a file)')
})

const paneOf = { plugin: 'cockpit', component: 'Pane', requestId: 'cockpit', surface: 'desktop', props: { title: 'x', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as const
// Presses buttons on the card that came last, each once the card stood still.
async function press($: Engine, clock: { advance: (ms: number) => Promise<void> }, ...keys: string[]) {
  const pane = await $.ui.mount(paneOf)
  for (const key of keys) {
    await clock.advance(600)
    await pane.press({ key })
  }
  await pane.unmount()
}
test('the press decides, once the card stood still', { options: { language: 'en', pane: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  const asked = $.classic.PermissionRequest(touch)
  await seen.when(1)
  // A click meant for what was there before the card came does nothing.
  const pane = await $.ui.mount(paneOf)
  await pane.press({ key: 'cockpit-ask-1/allow' })
  expect(await pane.find({ type: 'Text', text: 'touch a.txt' })).toBeTruthy()
  await clock.advance(600)
  await pane.press({ key: 'cockpit-ask-1/allow' })
  await pane.unmount()
  expect((await asked).decision).toEqual({ behavior: 'allow' })
})

test("a pressed Deny declines; an answer in the app's dialog takes the card away", { options: { language: 'en', pane: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  let asked = $.classic.PermissionRequest(touch)
  await seen.when(1)
  await press($, clock, 'cockpit-ask-1/deny')
  expect((await asked).decision?.behavior).toBe('deny')
  asked = $.classic.PermissionRequest(touch)
  await seen.when(2)
  await $.session.state({ status: 'busy' })
  expect((await asked).decision).toBeUndefined()
})

const tea = { question: 'Tea or coffee?', header: 'Drink', multiSelect: false, options: [{ label: 'Tea', description: 'Green' }, { label: 'Coffee', description: '' }] }
const milk = { question: 'Milk?', header: 'Milk', multiSelect: false, options: [{ label: 'Yes', description: '' }, { label: 'No', description: '' }] }

test('only questions a press can answer get a card', () => {
  expect(readQuestions({ questions: [tea] })).toEqual([{ question: 'Tea or coffee?', options: [{ label: 'Tea', description: 'Green' }, { label: 'Coffee' }] }])
  expect(readQuestions({ questions: [tea, { ...milk, multiSelect: true }] })).toBeNull()
  expect(readQuestions({ questions: [{ question: 'Name?', kind: 'text' }] })).toBeNull()
})

test('questions are answered one after the other from the card', { options: { language: 'en', pane: false, sounds: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  const asked = $.classic.PermissionRequest({ tool_name: 'AskUserQuestion', tool_input: { questions: [tea, milk] } })
  await seen.when(1)
  await press($, clock, `cockpit-ask-1/0-1`, `cockpit-ask-1/1-0`)
  expect((await asked).decision).toEqual({ behavior: 'allow', updatedInput: { questions: [tea, milk], answers: { 'Tea or coffee?': 'Coffee', 'Milk?': 'Yes' } } })
})

test('with its card in view an ask needs no toast', { options: { language: 'en', pane: false, sounds: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  const asked = $.classic.PermissionRequest({ tool_name: 'AskUserQuestion', tool_input: { questions: [tea] } })
  await seen.when(1)
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  await clock.advance(500)
  expect(seen.toasts).toEqual([])
  await $.session.state({ status: 'busy' })
  expect((await asked).decision).toBeUndefined()
})

test('another chat of the computer may answer, in what was offered only', { options: { language: 'en', pane: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  const store = new Map<string, unknown>()
  // No card can show: nobody has this chat open.
  engine(on, seen, 'none')
  on('session.id', () => ({ value: 'me' }))
  on('session.root', () => ({ value: '/work/site' }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined } as never
  })
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined } as never
  })
  on('model.complete', () => ({ value: { isAnswered: true, text: 'Creates the file a.txt.' } }) as never)
  const asked = $.classic.PermissionRequest(touch)
  await clock.advance(1_000)
  const row = store.get('chat:me') as { state: string; ask: { id: string } }
  expect(row).toEqual({ title: 'site', state: 'waiting', at: row && (row as never as { at: number }).at, ask: { id: row.ask.id, kind: 'permission', tool: 'Bash', text: 'touch a.txt', explain: 'Creates the file a.txt.' } })
  store.set(`answer:${row.ask.id}`, { value: 'o1', at: 1_000_000 })
  await clock.advance(1_000)
  store.set(`answer:${row.ask.id}`, { value: 'allow', at: 1_000_000 })
  await clock.advance(1_000)
  expect((await asked).decision).toEqual({ behavior: 'allow' })
  expect(seen.opened).toEqual([])
  expect(store.has(`answer:${row.ask.id}`)).toBe(false)
})

test('no card in a terminal, and with other chats off nothing waits there', { options: { language: 'en', pane: false, otherChats: false } }, async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen, 'terminal')
  expect((await $.classic.PermissionRequest(touch)).decision).toBeUndefined()
  expect(seen.opened).toEqual([])
})

test('approve off: toast only', { options: { language: 'en', pane: false, approve: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect((await $.classic.PermissionRequest(touch)).decision).toBeUndefined()
  await clock.advance(500)
  expect(seen.opened).toEqual([])
  expect(seen.toasts).toEqual(['Claude needs your permission: Bash (Make a file)'])
})

test('each wait says once what for; one over at once says nothing', { options: { language: 'de', pane: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await $.session.state({ status: 'busy' })
  await clock.advance(500)
  expect(seen.toasts).toEqual([])
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  await clock.advance(500)
  expect(seen.toasts).toEqual(['Claude hat eine Frage an dich'])
})

test('the card draws the whole call and goes when the dialog was answered', { options: { language: 'en', pane: false } }, async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen)
  const asked = $.classic.PermissionRequest(touch)
  await seen.when(1)
  const card = await $.ui.mount(paneOf)
  expect(await card.find({ type: 'Text', text: 'touch a.txt' })).toBeTruthy()
  await card.unmount()
  await $.session.state({ status: 'busy' })
  expect((await asked).decision).toBeUndefined()
  // Opened for the card alone, the pane goes with it.
  expect(seen.opened).toEqual(['cockpit'])
  expect(seen.closed.at(-1)?.id).toBe('cockpit')
})

test('after /compact the band shows the new size, before the next reply', { options: { language: 'en', pane: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  let now = usage(150_000, 150_000)
  on('session.usage', () => ({ value: now }) as never)
  on('session.compact', (_, e) => {
    // The swap comes after the hooks; `precompute` swaps nothing.
    return { messages: e.messages, tokensBefore: 150_000, ...(e.trigger === 'precompute' ? {} : { tokensAfter: 4_000 }) }
  })
  engine(on, fresh())
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const band = () =>
    $.ui.mount({
      plugin: 'cockpit',
      component: 'AbovePrompt',
      surface: 'desktop',
      props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
    })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  let shown = await band()
  expect(await shown.find({ type: 'Text', text: '150k' })).toBeTruthy()
  await shown.unmount()

  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [] }] } as never)
  now = usage(undefined, 24_000)
  await clock.advance(400)
  shown = await band()
  expect(await shown.find({ type: 'Text', text: '24k' })).toBeTruthy()
  expect(await shown.find({ type: 'Text', text: '150k' })).toBeFalsy()
  await shown.unmount()
})
