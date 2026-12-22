import assert from 'node:assert/strict'
import nodeFs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createBridge } from '../cloud-app/bridge.js'
import { cloudState, prepare, readChats, send } from '../com.atakan19.claude.sdPlugin/lib/chats.js'

// The desktop app's file calls over a folder of the test's own.
function desktopFs(home) {
  const at = p => p.replace('~', home)
  return {
    readFile: (p, e) => nodeFs.readFile(at(p), e),
    writeFile: (p, d, e) => nodeFs.writeFile(at(p), d, e),
    rename: (a, b) => nodeFs.rename(at(a), at(b)),
    rm: (p, o) => nodeFs.rm(at(p), o),
    mkdir: (p, o) => nodeFs.mkdir(at(p), o),
    exists: p => nodeFs.access(at(p)).then(() => true, () => false),
    readdir: async p => (await nodeFs.readdir(at(p), { withFileTypes: true })).map(d => ({ name: d.name, isFile: d.isFile() })),
  }
}
// The artifact's database, as far as the bridge uses it.
function memoryDb() {
  const docs = new Map()
  const listeners = []
  const tell = (p, type) => listeners.forEach(l => l(p, type))
  const snap = p => ({ id: p.split('/').at(-1), exists: docs.has(p), data: () => docs.get(p), metadata: { fromCache: false } })
  return {
    docs,
    put(p, data) {
      docs.set(p, data)
      tell(p, 'modified')
    },
    doc(p) {
      return {
        set: async data => this.put(p, data),
        delete: async () => {
          if (docs.delete(p)) tell(p, 'removed')
        },
        onSnapshot(next) {
          listeners.push(q => q === p && next(snap(p)))
          queueMicrotask(() => next(snap(p)))
          return () => {}
        },
      }
    },
    collection(name) {
      return {
        onSnapshot(next) {
          listeners.push((p, type) => p.startsWith(`${name}/`) && next({ docChanges: () => [{ type, doc: snap(p) }] }))
          return () => {}
        },
      }
    },
  }
}
const row = (o = {}) => ({ v: 1, id: 'c1', title: 'Bakery', folder: 'site', state: 'waiting', at: 1, isOpen: false, asks: [{ id: 'p1', kind: 'permission', tool: 'Bash', text: 'ls' }], savedAt: 1_000_000, ...o })

test('a cloud chat reaches the folder, and a press goes back signed with the key the chats know', async () => {
  const home = await nodeFs.mkdtemp(path.join(os.tmpdir(), 'bridge-'))
  const dir = path.join(home, '.claude-deck')
  let time = 1_000_000
  const db = memoryDb()
  const start = () => createBridge({ db, fs: desktopFs(home), now: () => time })
  prepare(dir)
  await nodeFs.writeFile(path.join(dir, 'sessions', 'local.json'), JSON.stringify(row({ id: 'local', beat: time })))
  await nodeFs.writeFile(path.join(dir, 'sessions', 'old.json'), JSON.stringify(row({ id: 'old', cloud: true, beat: time })))
  const bridge = await start()
  await bridge.tick()
  assert.deepEqual(readChats(dir, time).map(c => c.id), ['local'])
  assert.equal(cloudState(dir, time), 'on')
  assert.equal(cloudState(dir, time + 120_000), 'off')

  db.put('chats/c1', row())
  db.put('chats/..', row())
  await bridge.settled()
  assert.deepEqual(readChats(dir, time).map(c => [c.id, c.asks.length]), [['c1', 1], ['local', 1]])

  send('c1', { askId: 'p1', value: 'allow' }, dir, time)
  await bridge.tick()
  await bridge.tick()
  const [order, ...more] = db.docs.get('orders/c1').list
  assert.equal(more.length, 0)
  assert.deepEqual(JSON.parse(order.body), { at: time, askId: 'p1', value: 'allow' })
  const known = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...db.docs.get('keys/pc') }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const isGood = text => crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, known, Buffer.from(order.sig, 'base64url'), new TextEncoder().encode(text))
  assert.equal(await isGood(`c1\n${order.body}`), true)
  assert.equal(await isGood(`c2\n${order.body}`), false)

  // Another key in the database is put right, and a new start keeps the app's own.
  const key = db.docs.get('keys/pc')
  db.put('keys/pc', { x: 'a', y: 'b' })
  assert.deepEqual(db.docs.get('keys/pc'), key)
  await start()
  await new Promise(setImmediate)
  assert.deepEqual(db.docs.get('keys/pc'), key)
  await nodeFs.rm(home, { recursive: true })
})

test('a chat whose container is gone leaves the keys, one long silent the database', async () => {
  const home = await nodeFs.mkdtemp(path.join(os.tmpdir(), 'bridge-'))
  const dir = path.join(home, '.claude-deck')
  let time = 1_000_000
  const db = memoryDb()
  const bridge = await createBridge({ db, fs: desktopFs(home), now: () => time })
  db.put('chats/work', row({ state: 'working', asks: [] }))
  db.put('chats/done', row({ state: 'done', asks: [] }))
  db.put('chats/wait', row())
  await bridge.tick()
  assert.deepEqual(readChats(dir, time).map(c => c.isAsleep), [false, false, false])
  time += 200_000
  await bridge.tick()
  assert.deepEqual(readChats(dir, time).map(c => [c.id, c.isAsleep]), [['done', false], ['wait', true]])
  time += 200_000
  await bridge.tick()
  assert.deepEqual(readChats(dir, time).map(c => [c.id, c.isAsleep]), [['done', true], ['wait', true]])
  time += 25 * 3600_000
  await bridge.tick()
  assert.deepEqual(readChats(dir, time), [])
  assert.deepEqual([...db.docs.keys()], ['keys/pc'])
  await nodeFs.rm(home, { recursive: true })
})
