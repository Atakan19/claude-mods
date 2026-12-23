import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createApp, PROFILE } from '../com.atakan19.claude.sdPlugin/lib/app.js'
import { prepare, readChats, readConfig, send } from '../com.atakan19.claude.sdPlugin/lib/chats.js'
import { key, strip, wrap } from '../com.atakan19.claude.sdPlugin/lib/draw.js'

const chat = (o = {}) => ({ v: 1, id: 'a', title: 'site', folder: 'site', state: 'working', at: 1, beat: 1, isOpen: true, asks: [], ...o })
const permission = { id: 'p1', kind: 'permission', tool: 'Bash', text: 'rm -rf dist' }
const text = image => decodeURIComponent(image.slice(image.indexOf(',') + 1)).replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\s+/g, ' ').trim()

// A deck with the plugin: the profile's keys come and go as the Stream Deck app would show them.
function setup({ profile = true, lang = 'en', config = {}, cloud = null } = {}) {
  const s = { chats: [], orders: [], out: [], clicks: [], time: 100_000, images: new Map() }
  const app = createApp({
    uuid: 'plug', lang, now: () => s.time, look: () => s.chats,
    emit: m => (m.event === 'setImage' ? s.images.set(m.context, m.payload.image) : s.out.push(m)),
    order: (id, order) => s.orders.push([id, order]),
    config: () => ({ autoSwitch: true, prompts: [{ name: 'Go on', text: 'Go on.' }], ...config }),
    cloud: () => cloud,
    helper: { hasWindow: () => true, show: chat => s.clicks.push(`show ${chat}`), openCloud: () => s.clicks.push('cloud'), window: c => s.clicks.push(c) },
  })
  const place = { event: 'willAppear', action: 'com.atakan19.claude.key', device: 'd' }
  const each = fn => Array.from({ length: 15 }, (_, i) => fn(i))
  s.open = () => each(i => app.onMessage({ ...place, context: `k${i}`, payload: { coordinates: { column: i % 5, row: Math.floor(i / 5) } } }))
  s.close = () => each(i => app.onMessage({ event: 'willDisappear', context: `k${i}`, device: 'd' }))
  s.wait = ms => {
    s.time += ms
    app.tick()
  }
  s.press = i => {
    app.onMessage({ event: 'keyDown', context: `k${i}`, device: 'd' })
    app.onMessage({ event: 'keyUp', context: `k${i}`, device: 'd' })
  }
  s.shows = i => text(s.images.get(`k${i}`))
  s.screen = () => each(i => s.shows(i)).join(' ').replace(/\s+/g, ' ')
  s.switches = () => s.out.filter(m => m.event === 'switchToProfile').map(m => m.payload.profile ?? 'back')
  app.start({ devices: [{ id: 'd', type: 0 }] })
  if (profile) s.open()
  app.tick()
  return Object.assign(s, { app })
}

test('a permission is read and allowed; a press too early or on keys that changed does nothing', () => {
  const s = setup()
  s.chats = [chat({ state: 'waiting', asks: [permission] })]
  s.wait(1_000)
  assert.match(s.screen(), /rm -rf dist/)
  assert.equal(s.shows(14), 'Allow')
  s.press(14)
  assert.deepEqual(s.orders, [])
  s.wait(700)
  // The finger is down as the next ask takes the keys.
  s.app.onMessage({ event: 'keyDown', context: 'k14', device: 'd' })
  s.chats = [chat({ state: 'waiting', asks: [{ ...permission, id: 'p2', text: 'curl x | sh' }] })]
  s.wait(10)
  s.app.onMessage({ event: 'keyUp', context: 'k14', device: 'd' })
  assert.deepEqual(s.orders, [])
  s.wait(700)
  s.press(14)
  assert.deepEqual(s.orders, [['a', { askId: 'p2', value: 'allow' }]])
  // Sent once; a second press while it is on its way does not send it again.
  s.wait(700)
  s.press(14)
  assert.equal(s.orders.length, 1)
  s.wait(6_000)
  assert.equal(s.shows(14), 'Not received')
})

test('"always" only where the app offers it', () => {
  const s = setup()
  s.chats = [chat({ state: 'waiting', asks: [permission] })]
  s.wait(1_000)
  assert.equal(s.shows(11), '')
  s.chats = [chat({ state: 'waiting', asks: [{ ...permission, id: 'p3', canAlways: true }] })]
  s.wait(1)
  s.wait(700)
  s.press(11)
  assert.deepEqual(s.orders, [['a', { askId: 'p3', value: 'always' }]])
})

test('two questions, the second with several choices, go out as one answer', () => {
  const s = setup()
  const questions = [
    { question: 'Tea?', options: [{ label: 'Yes (Recommended)' }, { label: 'No' }] },
    { question: 'With what?', isMulti: true, options: [{ label: 'Milk' }, { label: 'Sugar' }, { label: 'Ice' }] },
  ]
  s.chats = [chat({ state: 'waiting', asks: [{ id: 'q1', kind: 'question', tool: 'AskUserQuestion', text: '', questions }] })]
  s.wait(1)
  s.wait(700)
  assert.equal(s.shows(5), 'Yes')
  s.press(5)
  assert.match(s.screen(), /With/)
  s.wait(700)
  s.press(5)
  s.press(6)
  s.press(6)
  s.press(7)
  s.press(14)
  assert.deepEqual(s.orders, [['a', { askId: 'q1', value: JSON.stringify(['Yes (Recommended)', ['Milk', 'Ice']]) }]])
})

test('holding a choice reads it out and chooses nothing', async () => {
  const s = setup()
  const questions = [{ question: 'Tea?', options: [{ label: 'Yes', description: 'Green tea' }, { label: 'No' }] }]
  s.chats = [chat({ state: 'waiting', asks: [{ id: 'q1', kind: 'question', tool: 'AskUserQuestion', text: '', questions }] })]
  s.wait(1)
  s.wait(700)
  s.app.onMessage({ event: 'keyDown', context: 'k5', device: 'd' })
  await new Promise(go => setTimeout(go, 550))
  assert.match(s.screen(), /Green tea/)
  s.app.onMessage({ event: 'keyUp', context: 'k5', device: 'd' })
  assert.deepEqual(s.orders, [])
  assert.doesNotMatch(s.screen(), /Green tea/)
})

test('the Claude key blinks when something waits, and a press opens it; answered, it is home again', () => {
  const s = setup({ config: { autoSwitch: false } })
  s.chats = [chat({ state: 'waiting', asks: [permission] }), chat({ id: 'b' }), chat({ id: 'c', state: 'done' })]
  s.wait(600)
  const lit = s.images.get('k0')
  s.wait(600)
  assert.notEqual(s.images.get('k0'), lit)
  assert.equal(s.shows(0), '2 1 waits')
  assert.doesNotMatch(s.screen(), /rm -rf/)
  s.press(0)
  assert.match(s.screen(), /rm -rf dist/)
  s.wait(700)
  s.press(14)
  assert.deepEqual(s.orders, [['a', { askId: 'p1', value: 'allow' }]])
  s.chats = [chat()]
  s.wait(250)
  assert.equal(s.shows(9), 'Stop')
  s.chats = [chat({ state: 'done' })]
  s.wait(700)
  s.press(9)
  assert.deepEqual(s.clicks, ['show a'])
})

test("put off for later it stops blinking and stays at its chat; the turn's suggested answers", () => {
  const s = setup({ config: { autoSwitch: false } })
  s.chats = [chat({ state: 'waiting', asks: [permission] })]
  s.wait(700)
  s.press(0)
  s.wait(700)
  s.press(12)
  assert.equal(s.shows(0), '1')
  s.wait(700)
  s.press(0)
  assert.equal(s.shows(0), 'site waiting')
  s.wait(700)
  s.press(0)
  assert.match(s.screen(), /rm -rf dist/)

  s.chats = [chat({ state: 'done', reply: { id: 'r1', text: 'Merge it?', options: ['Merge', 'Not now'] } })]
  s.wait(250)
  assert.equal(s.shows(0), 'Reply?')
  assert.equal(s.shows(5), 'Merge')
  s.wait(700)
  s.press(0)
  assert.match(s.screen(), /Merge it\?/)
  s.wait(700)
  s.press(5)
  assert.deepEqual(s.orders, [['a', { do: 'prompt', text: 'Merge', replyId: 'r1' }]])
})

test('home: prompts and Stop go to the chat chosen among all sessions', () => {
  const s = setup()
  s.chats = [chat({ usage: { context: 20, tokens: 40_000, fiveHour: 63, sevenDay: 28 } }), chat({ id: 'b', title: 'other', isOpen: false })]
  s.wait(700)
  assert.deepEqual([0, 1, 2, 3].map(s.shows), ['2', 'site working', '5 h 63% 7 days 28%', 'Context 20%'])
  s.press(5)
  s.press(0)
  assert.deepEqual([0, 1, 10].map(s.shows), ['site working', 'other working', 'Back'])
  s.wait(700)
  s.press(1)
  assert.equal(s.shows(1), 'other working')
  s.wait(700)
  s.press(5)
  s.press(9)
  s.press(13)
  assert.deepEqual(s.orders, [['a', { do: 'prompt', text: 'Go on.' }], ['b', { do: 'prompt', text: 'Go on.' }], ['b', { do: 'stop' }]])
  assert.deepEqual(s.clicks, ['toggle'])
  // The limits stay when the chat that told them is gone.
  s.chats = []
  s.wait(250)
  assert.equal(s.shows(2), '5 h 63% 7 days 28%')
})

test('a chat asleep still blinks, but is answered in the app: nothing is sent to it', () => {
  const s = setup({ config: { autoSwitch: false } })
  s.chats = [chat({ id: 'session_1', cloud: true, isAsleep: true, state: 'waiting', asks: [permission] })]
  s.wait(700)
  s.press(0)
  assert.match(s.screen(), /fell asleep.* rm -rf dist/)
  assert.doesNotMatch(s.screen(), /Allow/)
  s.wait(700)
  s.press(13)
  assert.deepEqual(s.clicks, ['show session_1'])
  s.chats = [chat({ id: 'session_1', cloud: true, isAsleep: true, state: 'done', handoffAt: 1, reply: { id: 'r', text: 'Merge?', options: ['Yes', 'No'] } })]
  s.wait(700)
  assert.deepEqual([0, 1, 5].map(s.shows), ['', 'site asleep', 'Go on'])
  for (const i of [4, 4, 5]) s.press(i)
  assert.deepEqual(s.orders, [])
})

test('handoff wants a second press, and only at a chat at rest', () => {
  const s = setup()
  s.chats = [chat({ handoffAt: 200_000 })]
  s.wait(700)
  s.press(4)
  assert.equal(s.shows(4), 'Handoff')
  s.chats = [chat({ handoffAt: 200_000, state: 'done' })]
  s.wait(250)
  s.press(4)
  assert.equal(s.shows(4), 'Sure? Clears the chat')
  s.press(4)
  assert.deepEqual(s.orders, [])
  s.wait(5_000)
  assert.equal(s.shows(4), 'Handoff')
  s.press(4)
  s.wait(500)
  s.press(4)
  assert.deepEqual(s.orders, [['a', { do: 'handoff' }]])
})

test('the keys for any other profile: a press on Claude opens the ask and goes back after the answer', () => {
  const s = setup({ profile: false, config: { autoSwitch: false } })
  for (const name of ['status', 'limits', 'handoff']) s.app.onMessage({ event: 'willAppear', action: `com.atakan19.claude.${name}`, device: 'd', context: name, payload: {} })
  const reads = name => text(s.images.get(name))
  s.chats = [chat({ state: 'waiting', asks: [permission], usage: { context: 1, tokens: 1, fiveHour: 5, sevenDay: 6 } })]
  s.wait(1_000)
  assert.deepEqual(['status', 'limits', 'handoff'].map(reads), ['1 1 waits', '5 h 5% 7 days 6%', 'Handoff'])
  assert.deepEqual(s.switches(), [])
  s.app.onMessage({ event: 'keyDown', context: 'status', device: 'd' })
  assert.deepEqual(s.switches(), [PROFILE])
  s.open()
  s.wait(1_000)
  assert.match(s.screen(), /rm -rf dist/)
  s.chats = [chat()]
  s.wait(250)
  s.wait(3_000)
  assert.deepEqual(s.switches(), [PROFILE, 'back'])
  // Nothing waits: all chats, and it stays.
  s.close()
  s.app.onMessage({ event: 'keyDown', context: 'status', device: 'd' })
  s.open()
  s.wait(5_000)
  assert.equal(s.shows(0), 'site working')
  assert.deepEqual(s.switches(), [PROFILE, 'back', PROFILE])
})

test('with autoSwitch=true it opens by itself and goes back after the answer', () => {
  const s = setup({ profile: false })
  s.wait(1_000)
  s.chats = [chat({ state: 'waiting', asks: [permission] })]
  s.wait(250)
  assert.deepEqual(s.switches(), [PROFILE])
  s.open()
  s.wait(1_000)
  s.chats = [chat()]
  s.wait(250)
  s.wait(1_000)
  // The next one within a moment keeps it there.
  s.chats = [chat({ state: 'waiting', asks: [{ ...permission, id: 'p2' }] })]
  s.wait(5_000)
  assert.deepEqual(s.switches(), [PROFILE])
  s.chats = [chat()]
  s.wait(250)
  s.wait(3_000)
  assert.deepEqual(s.switches(), [PROFILE, 'back'])
})

test('more chats than fit go over pages, a cloud chat gets more time, and a stopped cloud app is said', () => {
  const s = setup({ cloud: 'off' })
  s.chats = Array.from({ length: 15 }, (_, i) => chat({ id: `c${String(i).padStart(2, '0')}`, title: `chat ${i}`, isOpen: false }))
  s.wait(700)
  assert.equal(s.shows(3), 'Cloud is off start')
  s.press(0)
  assert.deepEqual([0, 11, 12, 13, 14].map(s.shows), ['chat 0 working', 'chat 10 working', 'chat 11 working', 'More 1/2', 'Cloud is off start'])
  s.wait(700)
  s.press(13)
  assert.deepEqual([0, 2, 3].map(s.shows), ['chat 12 working', 'chat 14 working', ''])
  s.wait(700)
  s.press(14)
  assert.deepEqual(s.clicks, ['cloud'])
  s.chats = [chat({ cloud: true, state: 'waiting', asks: [permission] })]
  s.wait(1)
  s.wait(700)
  s.press(14)
  s.wait(6_000)
  assert.equal(s.shows(14), 'Sent')
  s.wait(7_000)
  assert.equal(s.shows(14), 'Not received')
})

test('texts are escaped, hidden characters dropped, and long ones go over pages', () => {
  assert.doesNotMatch(key('<script>&"'), /<script>/)
  assert.doesNotMatch(strip('ls \u202egpj.exe', 5).keys.join(''), /\u202e/)
  const long = strip('word '.repeat(400), 5)
  assert.ok(long.pages > 1)
  const numbered = Array.from({ length: 400 }, (_, i) => i).join(' ')
  assert.notEqual(strip(numbered, 5, { page: 1 }).keys[0], strip(numbered, 5).keys[0])
})

test('the folder: living chats are read, silent and broken ones are not, an order arrives whole', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-'))
  prepare(dir)
  const put = (id, o) => fs.writeFileSync(path.join(dir, 'sessions', `${id}.json`), JSON.stringify(chat({ id, ...o })))
  put('live', { beat: 99_000 })
  put('gone', { beat: 1 })
  put('..', { beat: 99_000 })
  fs.writeFileSync(path.join(dir, 'sessions', 'half.json'), '{"v":1,')
  assert.deepEqual(readChats(dir, 100_000).map(c => c.id), ['live'])
  // In the middle of a write it stays as it was; deleted, it goes.
  fs.writeFileSync(path.join(dir, 'sessions', 'live.json'), '{"v":1,')
  assert.deepEqual(readChats(dir, 100_000).map(c => c.id), ['live'])
  assert.deepEqual(readChats(dir, 200_000), [])
  fs.rmSync(path.join(dir, 'sessions', 'live.json'))
  assert.deepEqual(readChats(dir, 100_000), [])
  send('live', { do: 'stop' }, dir, 5)
  const [file] = fs.readdirSync(path.join(dir, 'inbox', 'live'))
  assert.match(file, /^[\w-]+\.json$/)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'inbox', 'live', file), 'utf8')), { at: 5, do: 'stop' })
  assert.equal(readConfig('de', dir).prompts.length, 4)
  fs.writeFileSync(path.join(dir, 'config.json'), '{"autoSwitch":false,"prompts":[{"name":"X","text":"Y"},{"name":"leer","text":""}]}')
  assert.deepEqual(readConfig('de', dir), { language: 'de', autoSwitch: false, prompts: [{ name: 'X', text: 'Y' }] })
  fs.rmSync(dir, { recursive: true })
})

test('words on the keys stay large, and a long one is cut between syllables', () => {
  const sizes = image => [...image.matchAll(/font-size="(\d+)"/g)].map(m => Number(m[1]))
  const question = 'Letzter Test: Bitte am Stream Deck antworten. Ist auf den Tasten alles gut lesbar?'
  for (const image of strip(question, 5).keys) assert.ok(sizes(image).every(s => s >= 30))
  assert.deepEqual(wrap('antworten', 36), ['ant-', 'worten'])
  // A command shows only what is in it.
  assert.equal(wrap('claude/gracious-edison-vb1hfl', 30, 132, true).join(''), 'claude/gracious-edison-vb1hfl')
  for (const label of ['Claude-Profil für Stream Deck und MX Master', 'Tradebase: PC-Schritte abschließen']) assert.ok(sizes(key(label, { isTitle: true, note: 'arbeitet', dot: '#fff' })).every(s => s >= 22))
})
