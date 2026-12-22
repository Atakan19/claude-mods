import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { askLabel, askText, isAnswerable } from '../hooks/ask'

const usage = (tokens?: number, total = 0) => ({
  startedAt: 0,
  context: { window: 200_000, ...(tokens === undefined ? {} : { tokens, percent: Math.round(tokens / 2000) }), breakdown: { totalTokens: total, categories: [{ name: 'Messages', tokens: total, kind: 'used' }] } },
  rateLimits: [],
  cost: { usd: 0 },
})

// The engine beneath: what the parts under test ask for.
function engine(on: On, seen: { toasts: string[]; opened: string[]; closed: { id: string; value?: unknown }[] }, reply: (id: string) => unknown = () => undefined, surface = 'desktop') {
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
  on('ui.open', async (_, e) => {
    seen.opened.push(e.id)
    return { value: { isPlaced: true, value: await reply(e.id) } } as never
  })
  on('ui.close', (_, e) => {
    seen.closed.push({ id: e.id, value: e.value })
    return { value: undefined } as never
  })
}
const fresh = () => ({ toasts: [] as string[], opened: [] as string[], closed: [] as { id: string; value?: unknown }[] })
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

test('the press decides; closing the card leaves it to the dialog', { options: { language: 'en', pane: false } }, async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  let answer: unknown = 'allow'
  engine(on, seen, () => answer)
  expect((await $.classic.PermissionRequest(touch)).decision).toEqual({ behavior: 'allow' })
  answer = 'deny'
  expect((await $.classic.PermissionRequest(touch)).decision?.behavior).toBe('deny')
  answer = undefined
  expect((await $.classic.PermissionRequest(touch)).decision).toBeUndefined()
})

test('no card for a device call, in a terminal, or with approve off', { options: { language: 'en', pane: false } }, async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen, () => 'allow', 'terminal')
  expect((await $.classic.PermissionRequest(touch)).decision).toBeUndefined()
  expect(seen.opened).toEqual([])
})

test('approve off: toast only', { options: { language: 'en', pane: false, approve: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  engine(on, seen, () => 'allow')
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

test('the card draws the call and its buttons, and goes when the dialog was answered', { options: { language: 'en', pane: false } }, async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const seen = fresh()
  let done = (_: unknown) => {}
  let isOpen = () => {}
  const opened = new Promise<void>(resolve => (isOpen = resolve))
  engine(on, seen, () => {
    isOpen()
    return new Promise(resolve => (done = resolve))
  })
  const asked = $.classic.PermissionRequest(touch)
  await opened
  const id = seen.opened[0]!
  const card = await $.ui.mount({
    plugin: 'cockpit',
    component: 'Pane',
    requestId: id,
    surface: 'desktop',
    props: { title: 'Permission', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  expect(await card.find({ type: 'Text', text: 'touch a.txt' })).toBeTruthy()
  await card.press({ key: 'allow' })
  await card.press({ key: 'deny' })
  expect(seen.closed).toEqual([{ id, value: 'allow' }, { id, value: 'deny' }])
  await card.unmount()
  // Answered in the app: the session works again and the card is closed with no value.
  await $.session.state({ status: 'busy' })
  expect(seen.closed.at(-1)).toEqual({ id, value: undefined })
  done(undefined)
  expect((await asked).decision).toBeUndefined()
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
