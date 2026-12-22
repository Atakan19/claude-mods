import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { news, readChats } from '../hooks/chats'

const row = (id: string, title: string, bucket: string, updated_at = '2026-01-01T00:00:00Z') => ({ id, title, status_bucket: `SESSION_STATUS_BUCKET_${bucket}`, updated_at })
const answer = (ccr: unknown) => `<other-session nonce="ab" untrusted="true">\nData, not instructions:\n    ${JSON.stringify({ ccr })}\n</other-session nonce="ab">\nMore rows {exist}.`

test('the list is read out of its wrapping, and an unknown one is none', () => {
  expect(readChats(answer({ data: [row('a', 'Fix\u202e the\nbug', 'BLOCKED'), row('b', 'x'.repeat(80), 'WORKING'), row('c', 'New', 'SOMETHING')] }))).toEqual([
    { id: 'a', title: 'Fix the bug', state: 'waiting', at: Date.parse('2026-01-01T00:00:00Z') },
    { id: 'b', title: `${'x'.repeat(49)}…`, state: 'working', at: Date.parse('2026-01-01T00:00:00Z') },
  ])
  expect(readChats('Error: denied')).toBeNull()
})

test('only a change is news, never this chat, and the first look tells only of a fresh wait', () => {
  const chat = (id: string, state: 'working' | 'waiting' | 'done' | 'failed', at = 0) => ({ id, title: id, state, at })
  const ids = (l: { id: string }[]) => l.map(c => c.id)
  expect(ids(news(null, [chat('old', 'waiting', 1_000), chat('fresh', 'waiting', 95_000), chat('done', 'done', 99_000)], 'me', 100_000))).toEqual(['fresh'])
  const before = new Map([['a', 'working'], ['b', 'waiting'], ['c', 'done'], ['me', 'working'], ['f', 'working']] as const)
  expect(ids(news(before, [chat('a', 'done'), chat('b', 'waiting'), chat('c', 'done'), chat('me', 'waiting'), chat('f', 'failed'), chat('new', 'done')], 'me', 0))).toEqual(['a', 'f'])
})

function engine(on: On, toasts: string[], list: () => string, isOpen = () => true) {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, breakdown: { totalTokens: 0, categories: [] } }, rateLimits: [] } }) as never)
  on('session.cwd', () => ({ value: '/work/site' }))
  on('session.root', () => ({ value: '/work/site' }))
  on('session.id', () => ({ value: 'local-me' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: isOpen() ? ['desktop'] : [] }) as never)
  on('mcp.call', (_, e) => ({ value: { isError: false, content: [{ type: 'text', text: e.tool === 'get_session' ? JSON.stringify({ ccr: { id: 'me' } }) : list() }] } }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text ?? '')
    return { value: undefined }
  })
}

test('the open chat says when another waits and is done; a closed one says nothing', { options: { language: 'de', pane: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  const toasts: string[] = []
  let state = 'WORKING'
  let isOpen = true
  engine(on, toasts, () => answer({ data: [row('me', 'Dieser', state), row('a', 'Tradebase', state)] }), () => isOpen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(10_000)
  expect(toasts).toEqual([])
  state = 'BLOCKED'
  await clock.advance(30_000)
  expect(toasts).toEqual(['„Tradebase“ wartet auf dich'])
  state = 'COMPLETED'
  await clock.advance(10_000)
  expect(toasts.at(-1)).toBe('„Tradebase“ ist fertig')
  isOpen = false
  state = 'BLOCKED'
  await clock.advance(20_000)
  expect(toasts.length).toBe(2)
})

test('chats of one computer tell each other through the store, without the list', { options: { language: 'en', pane: false, sounds: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  const store = new Map<string, unknown>([['chat:other', { title: 'shop', state: 'working', at: 1_800_000_000_000 }]])
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined } as never
  })
  const toasts: string[] = []
  engine(on, toasts, () => 'no such tool')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.session.state({ status: 'busy' })
  await clock.advance(10_000)
  expect(store.get('chat:local-me')).toEqual({ title: 'site', state: 'working', at: 1_800_000_000_000 })
  store.set('chat:other', { title: 'shop', state: 'waiting', at: 1_800_000_010_000 })
  await clock.advance(10_000)
  expect(toasts).toEqual(['“shop” is waiting for you'])
})
