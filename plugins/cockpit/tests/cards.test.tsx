import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { cardOf } from '../hooks/chats'

const T0 = 1_800_000_000_000
const chat = (state: 'waiting' | 'done' | 'failed', more = {}) => ({ id: 'x', title: 'shop', state, at: 0, ...more })
const props = { maxColumns: 12, floatRows: 40, floatColumns: 90, isWorking: false, view: {} }

test('each kind of news is a card of its own, and a long call has no buttons', () => {
  expect(cardOf(chat('done', { text: 'Fixed it.' }), 1)).toMatchObject({ kind: 'done', text: 'Fixed it.' })
  expect(cardOf(chat('failed'), 1).kind).toBe('failed')
  expect(cardOf(chat('waiting'), 1).askId).toBeUndefined()
  expect(cardOf(chat('waiting', { ask: { id: 'q', kind: 'permission', tool: 'Bash', text: 'ls' } }), 1)).toMatchObject({ kind: 'waiting', code: 'ls', askId: 'q' })
  expect(cardOf(chat('waiting', { ask: { id: 'q', kind: 'permission', tool: 'Bash', text: 'x'.repeat(900) } }), 1).askId).toBeUndefined()
  expect(cardOf(chat('waiting', { ask: { id: 'q', kind: 'question', tool: 'AskUserQuestion', text: 'Tea?', options: ['Yes', 'No'] } }), 1)).toMatchObject({ kind: 'question', options: ['Yes', 'No'] })
})

function engine(on: On, toasts: string[], prompts: string[], store: Map<string, unknown>) {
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

test('another chat is answered from its floating card; the toast speaks only where none floats', { options: { language: 'en', pane: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const store = new Map<string, unknown>([['chat:other', { title: 'shop', state: 'working', at: T0 }]])
  const toasts: string[] = []
  engine(on, toasts, [], store)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(3_000)
  const cell = await $.ui.mount({ plugin: 'cockpit', component: 'BesidePrompt', surface: 'desktop', props })
  store.set('chat:other', { title: 'shop', state: 'waiting', at: T0, ask: { id: 'q1', kind: 'permission', tool: 'Bash', text: 'rm -r dist', explain: 'Deletes the folder dist.' } })
  await clock.advance(3_000)
  expect(toasts).toEqual([])
  expect(await cell.find({ type: 'Text', text: 'shop: permission needed' })).toBeTruthy()
  expect(await cell.find({ type: 'Text', text: 'rm -r dist' })).toBeTruthy()
  const click = async () => {
    await cell.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: 'chat:other/allow' })
    await cell.pointer({ type: 'up', x: 1, y: 0, button: 'left', in: 'chat:other/allow' })
  }
  // A click meant for what was there before the card came does nothing.
  await click()
  expect(store.has('answer:q1')).toBe(false)
  await cell.advance(700)
  await click()
  expect((store.get('answer:q1') as { value: string }).value).toBe('allow')
  expect(await cell.find({ type: 'Text', text: 'rm -r dist' })).toBeFalsy()
  // This chat asks something: the app takes the cell away, so the next news is a toast.
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  store.set('chat:third', { title: 'docs', state: 'waiting', at: T0 })
  await clock.advance(3_000)
  expect(toasts).toContain('“docs” is waiting for you')
  await cell.unmount()
})

test('a failed turn stands out and goes on at a press; a done one says what came of it', { options: { language: 'en', pane: false, sounds: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const toasts: string[] = []
  const prompts: string[] = []
  engine(on, toasts, prompts, new Map())
  on('model.complete', () => ({ value: { isAnswered: true, text: 'The start page is\nrebuilt.' } }) as never)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const cell = await $.ui.mount({ plugin: 'cockpit', component: 'BesidePrompt', surface: 'desktop', props })
  await $.turn.complete({ turnId: '1', reason: 'error', answer: 'API Error: 529', isAborted: false, durationMs: 1_000 } as never)
  await clock.advance(1)
  expect(await cell.find({ type: 'Text', text: 'API Error: 529' })).toBeTruthy()
  await cell.advance(700)
  await cell.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: 'own/retry' })
  await cell.pointer({ type: 'up', x: 1, y: 0, button: 'left', in: 'own/retry' })
  expect(prompts).toEqual(['Please continue where you left off.'])
  await $.turn.complete({ turnId: '2', reason: 'answer', answer: 'Long story', isAborted: false, durationMs: 40_000 } as never)
  await clock.advance(1)
  expect(await cell.find({ type: 'Text', text: 'The start page is rebuilt.' })).toBeTruthy()
  await clock.advance(10_000)
  expect(await cell.find({ type: 'Text', text: 'Claude is done' })).toBeFalsy()
  expect(toasts).toEqual([])
  await cell.unmount()
})
