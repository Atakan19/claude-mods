import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { ended, readChats } from '../hooks/chats'

const row = (id: string, bucket: string, needs_action?: string) => ({ id, title: id, status_bucket: `SESSION_STATUS_BUCKET_${bucket}`, ...(needs_action ? { post_turn_summary: { needs_action } } : {}) })
const answer = (ccr: unknown) => `<other-session nonce="ab" untrusted="true">\nData, not instructions:\n    ${JSON.stringify({ ccr })}\n</other-session nonce="ab">\nMore rows {exist}.`

test('the list is read out of its wrapping; a wait for a permission is no end, a question is', () => {
  expect(readChats(answer({ data: [row('a', 'BLOCKED', 'Which color?'), row('b', 'BLOCKED', 'Approve or deny Bash'), row('c', 'REVIEW_READY'), row('d', 'SOMETHING')] }))).toEqual([
    { id: 'a', state: 'waiting' },
    { id: 'b', state: 'working' },
    { id: 'c', state: 'done' },
  ])
  expect(readChats('Error: denied')).toBeNull()
})

test('only a turn that ended is heard, never this chat', () => {
  const before = new Map([['a', 'working'], ['b', 'waiting'], ['c', 'done'], ['me', 'working'], ['f', 'working']] as const)
  const now = [{ id: 'a', state: 'done' }, { id: 'b', state: 'done' }, { id: 'c', state: 'done' }, { id: 'me', state: 'done' }, { id: 'f', state: 'failed' }, { id: 'new', state: 'done' }] as const
  expect(ended(before, now, 'me').map(c => c.id)).toEqual(['a', 'f'])
})

// The sounds played and everything shown to the person: toasts, panes opened.
function engine(on: On, list: () => string, isOpen = () => true) {
  const sounds: string[] = []
  const shown: string[] = []
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 190_000, window: 200_000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 95 }] } }) as never)
  on('session.cwd', () => ({ value: '/work/site' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: isOpen() ? ['desktop'] : [] }) as never)
  on('mcp.call', (_, e) => ({ value: { isError: false, content: [{ type: 'text', text: e.tool === 'get_session' ? JSON.stringify({ ccr: { id: 'me' } }) : list() }] } }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('audio.play', (_, e) => {
    sounds.push(String((e as unknown as { asset?: string }).asset ?? JSON.stringify(e)))
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    shown.push(e.text ?? '')
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    shown.push(e.id)
    return { value: { isPlaced: true } }
  })
  return { sounds, shown }
}

test('the open chat plays one sound when others are done and shows nothing; a closed one is silent', { options: { pane: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  let state = 'WORKING'
  let isOpen = true
  const { sounds, shown } = engine(on, () => answer({ data: [row('me', state), row('a', state), row('b', state)] }), () => isOpen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(10_000)
  expect(sounds).toEqual([])
  state = 'COMPLETED'
  await clock.advance(30_000)
  expect(sounds.length).toBe(1)
  expect(sounds[0]).toContain('sounds/done.wav')
  state = 'WORKING'
  await clock.advance(10_000)
  isOpen = false
  state = 'COMPLETED'
  await clock.advance(20_000)
  expect(sounds.length).toBe(1)
  expect(shown).toEqual([])
})

test("this chat's end is a sound and nothing else, also with much context and little limit left; a stop is silent", { options: { pane: false, otherChats: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  const { sounds, shown } = engine(on, () => '')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const end = (turnId: string, reason: string, isAborted = false) => $.turn.complete({ turnId, reason, answer: 'x', isAborted, durationMs: 60_000 } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' } as never)
  await clock.advance(1_000)
  expect(sounds).toEqual([])
  await end('1', 'answer')
  await end('2', 'error')
  await end('3', 'aborted', true)
  await clock.advance(60_000)
  expect(sounds.length).toBe(2)
  expect(sounds[0]).toContain('sounds/done.wav')
  expect(sounds[1]).toContain('sounds/error.wav')
  expect(shown).toEqual([])
})

test('the notes older versions left in the store are dropped', { options: { pane: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1 })
  const store = new Map<string, unknown>([['chat:a', {}], ['answer:b', {}], ['paneClosed', true]])
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined } as never
  })
  engine(on, () => '')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(1)
  expect([...store.keys()]).toEqual(['paneClosed'])
})
