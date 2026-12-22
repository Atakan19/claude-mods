import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { cardOf } from '../hooks/chats'

const T0 = 1_800_000_000_000
const chat = (state: 'waiting' | 'done' | 'failed', more = {}) => ({ id: 'x', title: 'shop', state, at: 0, ...more })
const props = { title: 'x', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } as const
const tab = { plugin: 'cockpit', component: 'Pane', requestId: 'cockpit-notices', surface: 'desktop', props } as const

test('a card is for what can be pressed or failed; the toast alone tells the rest', () => {
  expect(cardOf(chat('done', { text: 'Fixed it.' }), 1)).toBe(null)
  expect(cardOf(chat('failed'), 1)?.kind).toBe('failed')
  expect(cardOf(chat('waiting'), 1)).toBe(null)
  expect(cardOf(chat('waiting', { ask: { id: 'q', kind: 'permission', tool: 'Bash', text: 'ls' } }), 1)).toMatchObject({ kind: 'waiting', code: 'ls', askId: 'q' })
  expect(cardOf(chat('waiting', { ask: { id: 'q', kind: 'permission', tool: 'Bash', text: 'x'.repeat(900) } }), 1)).toBe(null)
  expect(cardOf(chat('waiting', { ask: { id: 'q', kind: 'question', tool: 'AskUserQuestion', text: 'Tea?', options: ['Yes', 'No'] } }), 1)).toMatchObject({ kind: 'question', options: ['Yes', 'No'] })
})

// The tabs open beside the chat.
const tabs = new Set<string>()
let isRoomy = true
function engine(on: On, toasts: string[], prompts: string[], store: Map<string, unknown>) {
  tabs.clear()
  isRoomy = true
  on('ui.open', (_, e) => {
    tabs.add(e.id)
    return { value: { isPlaced: isRoomy } } as never
  })
  on('ui.close', (_, e) => {
    tabs.delete(e.id)
    return { value: undefined } as never
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, breakdown: { totalTokens: 0, categories: [] } }, rateLimits: [] } }) as never)
  on('session.cwd', () => ({ value: '/work/site' }))
  on('session.root', () => ({ value: '/work/site' }))
  on('session.id', () => ({ value: 'me' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: ['desktop'] }) as never)
  on('mcp.call', () => ({ value: { isError: true, content: [] } }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined } as never
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text } as never
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text ?? '')
    return { value: undefined }
  })
}

test('another chat is answered from a card beside the chat, a toast speaks only where none shows', { options: { language: 'en', pane: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const store = new Map<string, unknown>([['chat:other', { title: 'shop', state: 'working', at: T0 }]])
  const toasts: string[] = []
  engine(on, toasts, [], store)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(3_000)
  const pane = await $.ui.mount(tab)
  store.set('chat:other', { title: 'shop', state: 'waiting', at: T0, ask: { id: 'q1', kind: 'permission', tool: 'Bash', text: 'rm -r dist', explain: 'Deletes the folder dist.' } })
  await clock.advance(3_000)
  expect(toasts).toEqual([])
  expect(await pane.find({ type: 'Text', text: 'shop: permission needed' })).toBeTruthy()
  expect(await pane.find({ type: 'Text', text: 'rm -r dist' })).toBeTruthy()
  expect(tabs.has('cockpit-notices')).toBe(true)
  // A click meant for what was there before the card came does nothing.
  await pane.press({ key: 'chat:other/allow' })
  expect(store.has('answer:q1')).toBe(false)
  await clock.advance(600)
  await pane.press({ key: 'chat:other/allow' })
  expect((store.get('answer:q1') as { value: string }).value).toBe('allow')
  expect(await pane.find({ type: 'Text', text: 'rm -r dist' })).toBeFalsy()
  expect(tabs.has('cockpit-notices')).toBe(false)
  // Answered over there meanwhile: the card goes by itself.
  store.set('chat:third', { title: 'docs', state: 'waiting', at: T0, ask: { id: 'q2', kind: 'question', tool: 'AskUserQuestion', text: 'Tea?', options: ['Yes', 'No'] } })
  await clock.advance(3_000)
  expect(await pane.find({ type: 'Text', text: 'Tea?' })).toBeTruthy()
  store.set('chat:third', { title: 'docs', state: 'working', at: T0 })
  await clock.advance(3_000)
  expect(await pane.find({ type: 'Text', text: 'Tea?' })).toBeFalsy()
  // The app has no room for the tab: the toast says it.
  isRoomy = false
  store.set('chat:third', { title: 'docs', state: 'failed', at: T0 })
  await clock.advance(3_000)
  expect(toasts).toEqual(['“docs” failed'])
  await pane.unmount()
})

test('a failed turn stays with its reason and goes on at a press; a done one says what came of it', { options: { language: 'en', pane: false, sounds: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const toasts: string[] = []
  const prompts: string[] = []
  engine(on, toasts, prompts, new Map())
  on('model.complete', () => ({ value: { isAnswered: true, text: 'The start page is\nrebuilt.' } }) as never)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const pane = await $.ui.mount(tab)
  await $.turn.complete({ turnId: '1', reason: 'error', answer: 'API Error: 529', isAborted: false, durationMs: 1_000 } as never)
  await clock.advance(1)
  expect(await pane.find({ type: 'Text', text: 'API Error: 529' })).toBeTruthy()
  await clock.advance(600)
  await pane.press({ key: 'own/retry' })
  expect(prompts).toEqual(['Please continue where you left off.'])
  expect(await pane.find({ type: 'Text', text: 'API Error: 529' })).toBeFalsy()
  await $.turn.complete({ turnId: '2', reason: 'answer', answer: 'Long story', isAborted: false, durationMs: 40_000 } as never)
  await clock.advance(1)
  expect(toasts).toEqual(['Claude is done: The start page is rebuilt.'])
  await pane.unmount()
})
