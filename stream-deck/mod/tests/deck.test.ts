import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { deckQuestions, readDeckAnswers } from '../hooks/deck'

const HOME = '/home/me'
const DIR = `${HOME}/.claude-deck`
const ROW = `${DIR}/sessions/me.json`

// The engine beneath, with the folder a device shares held in memory.
function engine(on: On, files: Map<string, string>, seen: { prompts: string[]; aborted: string[] }) {
  mock.env(on, { HOME })
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({}) as never)
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 50_000, percent: 25, breakdown: { totalTokens: 0, categories: [] } }, rateLimits: [{ kind: 'five_hour', percentUsed: 40 }], cost: { usd: 0 } } }) as never)
  on('session.cwd', () => ({ value: '/work/site' }))
  on('session.root', () => ({ value: '/work/site' }))
  on('session.id', () => ({ value: 'me' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: ['terminal'] }) as never)
  on('classic.PermissionRequest', () => ({}))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }) as never)
  on('turn.abort', (_, e) => {
    seen.aborted.push(e.turnId)
    return { value: undefined } as never
  })
  on('prompt.submit', (_, e) => {
    seen.prompts.push(e.text)
    return { text: e.text } as never
  })
  on('tool.call', () => ({ result: {}, text: '' }) as never)
  on('model.complete', () => ({ value: { isAnswered: false, text: '' } }) as never)
  on('ui.toast', () => ({ value: undefined }))
  on('fs.exists', (_, e) => ({ value: [...files.keys()].some(f => f === e.path || f.startsWith(`${e.path}/`)) }) as never)
  on('fs.list', (_, e) => ({ value: [...files.keys()].filter(f => f.startsWith(`${e.path}/`)).map(f => ({ name: f.slice(e.path!.length + 1), kind: 'file', size: 1, mtimeMs: 0, isLink: false })) }) as never)
  on('fs.read', (_, e) => ({ value: files.get(e.path) }) as never)
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined } as never
  })
  on('fs.remove', (_, e) => {
    files.delete(e.path)
    return { value: undefined } as never
  })
}
const start = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const options = {} as const
const touch = { tool_name: 'Bash', tool_input: { command: 'touch a.txt', description: 'Make a file' } }
const setup = (hasDevice = true) => ({ files: new Map<string, string>(hasDevice ? [[`${DIR}/sessions/.keep`, '']] : []), seen: { prompts: [] as string[], aborted: [] as string[] } })
const rowOf = (files: Map<string, string>) => JSON.parse(files.get(ROW)!)

test('without a device nothing is written; one that comes later is found', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup(false)
  engine(on, files, seen)
  await $.session.start(start)
  await clock.advance(5_000)
  expect(files.size).toBe(0)
  expect((await $.classic.PermissionRequest(touch)).decision).toBeUndefined()
  files.set(`${DIR}/sessions/.keep`, '')
  await clock.advance(10_000)
  expect(rowOf(files)).toMatchObject({ v: 1, id: 'me', title: 'site', state: 'idle', asks: [], usage: { context: 25, fiveHour: 40 } })
})

test('a permission is shown whole and allowed from the device, once and only in time', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  await $.session.start(start)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  const asked = $.classic.PermissionRequest(touch)
  await clock.advance(1_000)
  const [ask] = rowOf(files).asks
  expect(ask).toMatchObject({ kind: 'permission', tool: 'Bash', text: 'touch a.txt' })
  expect(ask.canAlways).toBeUndefined()
  const send = async (name: string, order: unknown) => {
    files.set(`${DIR}/inbox/me/${name}.json`, JSON.stringify(order))
    await clock.advance(1_000)
  }
  // Too old, for another ask, not offered, or no JSON: none of them answers, and each is gone.
  await send('1', { at: 1, askId: ask.id, value: 'allow' })
  await send('2', { at: 1_002_000, askId: 'other', value: 'allow' })
  await send('3', { at: 1_003_000, askId: ask.id, value: 'always' })
  files.set(`${DIR}/inbox/me/4.json`, '{')
  await clock.advance(1_000)
  expect([...files.keys()].filter(f => f.includes('/inbox/'))).toEqual([])
  expect(rowOf(files).asks.length).toBe(1)
  await send('5', { at: 1_005_000, askId: ask.id, value: 'allow' })
  expect((await asked).decision).toEqual({ behavior: 'allow' })
  await clock.advance(1_000)
  expect(rowOf(files).asks).toEqual([])
})

test('an ask waits in a call of the engine, whose clock stands still, and ends it with the answer', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  const children: string[] = []
  on('process.spawn', async function* (_, e) {
    children.push(e.argv![0]!)
    try {
      await new Promise(() => {})
      yield { stream: 'stdout', text: '' }
    } finally {
      children.push('ended')
    }
    return { code: 0, signal: null } as never
  })
  await $.session.start(start)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  const asked = $.classic.PermissionRequest(touch)
  await clock.advance(200_000)
  expect(children).toEqual(['sleep'])
  const [ask] = rowOf(files).asks
  files.set(`${DIR}/inbox/me/1.json`, JSON.stringify({ at: 1_200_000, askId: ask.id, value: 'allow' }))
  await clock.advance(1_000)
  expect((await asked).decision).toEqual({ behavior: 'allow' })
})

test('an ask the app holds back until the hook is done goes on to the app', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  await $.session.start(start)
  const asked = $.classic.PermissionRequest(touch)
  await clock.advance(4_000)
  expect((await asked).decision).toBeUndefined()
  await clock.advance(1_000)
  expect(rowOf(files).asks).toEqual([])
})

test('"always" passes on the rules the app itself offers', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  await $.session.start(start)
  const rules = [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'touch *' }], behavior: 'allow', destination: 'localSettings' }]
  const asked = $.classic.PermissionRequest({ ...touch, permission_suggestions: rules } as never)
  await clock.advance(1_000)
  const [ask] = rowOf(files).asks
  expect(ask.canAlways).toBe(true)
  files.set(`${DIR}/inbox/me/1.json`, JSON.stringify({ at: 1_001_000, askId: ask.id, value: 'always' }))
  await clock.advance(1_000)
  expect((await asked).decision as unknown).toEqual({ behavior: 'allow', updatedPermissions: rules })
})

const tea = { question: 'Tea or coffee?', header: 'Drink', multiSelect: false, options: [{ label: 'Tea', description: 'Green' }, { label: 'Coffee', description: '' }] }
const extras = { question: 'With what?', header: 'Extras', multiSelect: true, options: [{ label: 'Milk', description: '' }, { label: 'Sugar', description: '' }, { label: 'Ice', description: '' }] }

test('answers are made of the choices alone', () => {
  const questions = deckQuestions({ questions: [tea, extras] })!
  expect(questions[1]).toEqual({ question: 'With what?', header: 'Extras', isMulti: true, options: [{ label: 'Milk' }, { label: 'Sugar' }, { label: 'Ice' }] })
  expect(deckQuestions({ questions: [{ question: 'Name?', kind: 'text' }] })).toBeNull()
  expect(readDeckAnswers('["Tea",["Milk","Ice"]]', questions)).toEqual(['Tea', 'Milk, Ice'])
  for (const bad of ['["Tea"]', '["Beer",["Milk"]]', '[["Tea","Coffee"],["Milk"]]', '["Tea",[]]', 'no']) expect(readDeckAnswers(bad, questions)).toBeNull()
})

test('two questions at once, one with several choices, are answered together', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  await $.session.start(start)
  const asked = $.classic.PermissionRequest({ tool_name: 'AskUserQuestion', tool_input: { questions: [tea, extras] } })
  await clock.advance(1_000)
  const [ask] = rowOf(files).asks
  expect(ask.questions.length).toBe(2)
  files.set(`${DIR}/inbox/me/1.json`, JSON.stringify({ at: 1_001_000, askId: ask.id, value: JSON.stringify(['Coffee', ['Milk', 'Sugar']]) }))
  await clock.advance(1_000)
  expect((await asked).decision).toEqual({ behavior: 'allow', updatedInput: { questions: [tea, extras], answers: { 'Tea or coffee?': 'Coffee', 'With what?': 'Milk, Sugar' } } })
})

test('answered in the app, the ask leaves the device', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  await $.session.start(start)
  const asked = $.classic.PermissionRequest(touch)
  await clock.advance(1_000)
  expect(rowOf(files).asks.length).toBe(1)
  await $.session.state({ status: 'busy' })
  expect((await asked).decision).toBeUndefined()
  await clock.advance(1_000)
  expect(rowOf(files)).toMatchObject({ asks: [], state: 'working' })
})

test('the suggested answers at the end of a turn, Stop, and a text of the device', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  await $.session.start(start)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await clock.advance(1_000)
  expect(rowOf(files).state).toBe('working')
  files.set(`${DIR}/inbox/me/1.json`, JSON.stringify({ at: 1_001_000, do: 'stop' }))
  await clock.advance(1_000)
  expect(seen.aborted).toEqual(['t1'])

  await $.tool.call({ tool: 'WrapUp', recap: 'Done.', ask: 'Merge it?', actions: [{ label: 'Merge it' }, { label: 'Not now' }, { action: 'verify' }] } as never)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'ok', isAborted: false, durationMs: 10 } as never)
  await clock.advance(1_000)
  const { reply, state } = rowOf(files)
  expect(state).toBe('done')
  expect(reply).toMatchObject({ text: 'Merge it?', options: ['Merge it', 'Not now'] })
  // An answer to an older question goes nowhere.
  files.set(`${DIR}/inbox/me/2.json`, JSON.stringify({ at: 1_003_000, do: 'prompt', text: 'Not now', replyId: 'old' }))
  await clock.advance(1_000)
  expect(seen.prompts).toEqual([])
  files.set(`${DIR}/inbox/me/3.json`, JSON.stringify({ at: 1_004_000, do: 'prompt', text: 'Merge it', replyId: reply.id }))
  await clock.advance(1_000)
  expect(seen.prompts).toEqual(['Merge it'])
  expect(rowOf(files).reply).toBeUndefined()

  // Handoff: the turn that saves the note.
  files.set(`${DIR}/inbox/me/4.json`, JSON.stringify({ at: 1_005_000, do: 'handoff' }))
  await clock.advance(1_000)
  expect(rowOf(files).handoffAt).toBe(200_000)
  expect(seen.prompts.length).toBe(2)
  expect(seen.prompts[1]).toContain('Handoff')
})

test('Handoff saves a note, then clears; a turn that failed clears nothing', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const { files, seen } = setup()
  engine(on, files, seen)
  const commands: string[] = []
  const filled: string[] = []
  on('command.run', (_, e) => {
    commands.push(e.command)
    return { text: '' } as never
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  await $.session.start(start)
  const round = async (n: number, reason: string) => {
    files.set(`${DIR}/inbox/me/${n}.json`, JSON.stringify({ at: 1_000_000 + n * 1_000, do: 'handoff' }))
    // A chat at rest looks once a second.
    await clock.advance(1_500)
    expect(seen.prompts.length).toBe(n)
    await $.turn.start({ text: 'save', turnId: `t${n}` })
    await $.turn.complete({ turnId: `t${n}`, reason, answer: '', isAborted: reason === 'aborted', durationMs: 10 } as never)
    await clock.advance(1_000)
  }
  await round(1, 'aborted')
  expect(commands).toEqual([])
  await round(2, 'answer')
  expect(commands).toEqual(['clear'])
  expect(filled.length).toBe(1)
  // A turn of the person's own clears nothing.
  await $.turn.complete({ turnId: 't3', reason: 'answer', answer: '', isAborted: false, durationMs: 10 } as never)
  await clock.advance(1_000)
  expect(commands).toEqual(['clear'])
})
