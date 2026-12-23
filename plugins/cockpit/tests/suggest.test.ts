import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { readGuess } from '../hooks/suggest'

test('a guess is one plain line, or none', () => {
  expect(readGuess('„Merge es\nbitte.“\n')).toBe('Merge es bitte.')
  expect(readGuess('Ja\u202e, mach das')).toBe('Ja , mach das')
  expect(readGuess('x'.repeat(200))).toBe('')
  expect(readGuess(' \n')).toBe('')
})

function engine(on: On, seen: { shown: string[]; asked: string[] }, isThere = () => true) {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 1_000, window: 200_000 }, rateLimits: [] } }) as never)
  on('session.cwd', () => ({ value: '/work' }))
  on('session.repo', () => ({ value: null }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', () => ({ result: {} }) as never)
  on('model.complete', (_, e) => {
    seen.asked.push(JSON.stringify(e))
    return { value: { isAnswered: true, text: 'Dann bau es ein.' } } as never
  })
  on('prompt.suggest', (_, e) => {
    if (isThere()) seen.shown.push(e.text)
    return { isShown: isThere() }
  })
}
const OPTIONS = { options: { pane: false, sounds: false, otherChats: false, deck: false } }
const end = (turnId: string, more = {}) => ({ turnId, reason: 'answer', answer: 'Soll ich es einbauen?', isAborted: false, durationMs: 1_000, ...more }) as never

test("a turn without a suggestion gets one: Claude's own answer first, else Haiku's guess", OPTIONS, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  const seen = { shown: [] as string[], asked: [] as string[] }
  engine(on, seen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ turnId: '1', text: 'Geht das?' } as never)
  await $.turn.complete(end('1'))
  await clock.advance(2_900)
  expect(seen.shown).toEqual([])
  await clock.advance(200)
  expect(seen.shown).toEqual(['Dann bau es ein.'])
  expect(seen.asked[0]).toContain('Geht das?')
  expect(seen.asked[0]).toContain('Soll ich es einbauen?')

  await $.turn.start({ turnId: '2', text: 'Ja' } as never)
  await $.tool.call({ tool: 'WrapUp', recap: 'x', ask: 'Merge?', actions: [{ label: 'Merge es' }, { label: 'Nicht jetzt' }] } as never)
  await $.turn.complete(end('2'))
  await clock.advance(500)
  expect(seen.shown.at(-1)).toBe('Merge es')
  expect(seen.asked.length).toBe(1)
})

test('none after a stop, a failure, or once the next turn runs', OPTIONS, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  const seen = { shown: [] as string[], asked: [] as string[] }
  engine(on, seen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ turnId: '1', text: 'a' } as never)
  await $.turn.complete(end('1', { reason: 'aborted', isAborted: true }))
  await clock.advance(5_000)
  await $.turn.start({ turnId: '2', text: 'a' } as never)
  await $.turn.complete(end('2', { reason: 'error' }))
  await clock.advance(5_000)
  await $.turn.start({ turnId: '3', text: 'a' } as never)
  await $.turn.complete(end('3'))
  await clock.advance(1_000)
  await $.turn.start({ turnId: '4', text: 'b' } as never)
  await clock.advance(5_000)
  expect(seen).toEqual({ shown: [], asked: [] })
})

test("the app's own guess stays, and costs no request", OPTIONS, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  const seen = { shown: [] as string[], asked: [] as string[] }
  engine(on, seen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ turnId: '1', text: 'a' } as never)
  await $.turn.complete(end('1'))
  await $.prompt.suggest({ text: 'run the tests' })
  await clock.advance(6_000)
  expect(seen).toEqual({ shown: ['run the tests'], asked: [] })
})

test('one that came while no app was open is there when it opens', OPTIONS, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  const seen = { shown: [] as string[], asked: [] as string[] }
  let isThere = false
  engine(on, seen, () => isThere)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ turnId: '1', text: 'a' } as never)
  await $.turn.complete(end('1'))
  await clock.advance(6_000)
  expect(seen.shown).toEqual([])
  isThere = true
  await $.session.attach({ surface: 'desktop', clientId: 'p' })
  await clock.advance(1_000)
  expect(seen.shown).toEqual(['Dann bau es ein.'])
  await $.session.attach({ surface: 'desktop', clientId: 'p' })
  await clock.advance(1_000)
  expect(seen.shown.length).toBe(1)
})

test('off: no request, no suggestion', { options: { ...OPTIONS.options, suggest: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  const seen = { shown: [] as string[], asked: [] as string[] }
  engine(on, seen)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ turnId: '1', text: 'a' } as never)
  await $.turn.complete(end('1'))
  await clock.advance(6_000)
  expect(seen).toEqual({ shown: [], asked: [] })
})
