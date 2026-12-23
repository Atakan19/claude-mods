// Carries the cloud chats' rows from the artifact's database into the folder the Stream Deck plugin reads, and
// what was pressed back to them, signed. `fs` is the desktop app's, with paths from the home folder.
export const DIR = '~/.claude-deck'
const SESSIONS = `${DIR}/sessions`
const INBOX = `${DIR}/inbox/cloud`
const KEY = `${DIR}/cloud-key.json`
const ALIVE = `${DIR}/cloud.json`

// The plugin takes a file silent for 35 s for a chat that is gone.
const BEAT_MS = 10_000
// A chat at work or waiting writes once a minute; silent, its machine in the cloud is gone or asleep.
const SILENT_MS = 150_000
// The cloud puts a machine to sleep after five minutes at rest, also while the chat waits for the person. Then
// nobody hears an answer there: only the Claude app wakes it.
const SLEEP_MS = 5 * 60_000
const REST_MS = 2 * 3600_000
const FORGET_MS = 24 * 3600_000
const ORDER_MS = 60_000

const base64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' }
const isId = id => /^[\w-]+$/.test(id)

export function isLive(row, now) {
  return now - row.savedAt < (row.state === 'working' ? SILENT_MS : row.state === 'waiting' ? FORGET_MS : REST_MS)
}
export const isAsleep = (row, now) => now - row.savedAt > (row.state === 'waiting' ? SILENT_MS : SLEEP_MS)

export async function createBridge({ db, fs, now = Date.now, onChange = () => {} }) {
  const rows = new Map()
  const written = new Map()
  const orders = new Map()
  let beatAt = 0
  let sent = 0

  // Whole or not at all: the plugin reads only names that end in .json.
  async function put(path, data) {
    await fs.writeFile(`${path}.tmp`, JSON.stringify(data), 'utf8')
    await fs.rename(`${path}.tmp`, path)
  }

  async function loadKey() {
    if (await fs.exists(KEY)) return JSON.parse(await fs.readFile(KEY, 'utf8'))
    const pair = await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify'])
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    await put(KEY, jwk)
    return jwk
  }

  await fs.mkdir(SESSIONS, { recursive: true })
  await fs.mkdir(INBOX, { recursive: true })
  const jwk = await loadKey()
  const secret = await crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, ALGORITHM, false, ['sign'])
  const publicKey = { x: jwk.x, y: jwk.y }

  // The chats trust the key that stands here: another one was not put there by this app.
  const stopKey = db.doc('keys/pc').onSnapshot(snap => {
    if (snap.metadata?.fromCache) return
    const there = snap.exists ? snap.data() : {}
    if (there.x !== publicKey.x || there.y !== publicKey.y) db.doc('keys/pc').set(publicKey).catch(() => {})
  }, error => onChange({ error: error.code }))

  // What an earlier run left behind.
  for (const f of await fs.readdir(INBOX)) if (f.isFile) await fs.rm(`${INBOX}/${f.name}`, { force: true })
  for (const f of await fs.readdir(SESSIONS)) {
    if (!f.isFile || !f.name.endsWith('.json')) continue
    const row = await fs.readFile(`${SESSIONS}/${f.name}`, 'utf8').then(JSON.parse).catch(() => null)
    if (row?.cloud === true) await fs.rm(`${SESSIONS}/${f.name}`, { force: true })
  }

  // One change after the other, so that a file never ends up older than its row.
  let queue = Promise.resolve()
  const next = job => (queue = queue.then(job).catch(error => onChange({ error: String(error?.message ?? error) })))

  async function show(id, isBeat) {
    const row = rows.get(id)
    const path = `${SESSIONS}/${id}.json`
    if (!row || !isLive(row, now())) {
      if (written.delete(id)) await fs.rm(path, { force: true })
      return
    }
    if (!isBeat && written.get(id) === row) return
    written.set(id, row)
    await put(path, { ...row, id, cloud: true, isAsleep: isAsleep(row, now()), beat: now() })
  }

  const tell = () => onChange({ chats: [...rows.values()].filter(r => isLive(r, now())), sent })

  const stopChats = db.collection('chats').onSnapshot(snap => {
    for (const change of snap.docChanges()) {
      const id = change.doc.id
      const row = change.type === 'removed' ? null : change.doc.data()
      if (!isId(id) || (row && (row.v !== 1 || !Array.isArray(row.asks)))) continue
      if (row) rows.set(id, row)
      else rows.delete(id)
      next(() => show(id, false))
    }
    tell()
  }, error => onChange({ error: error.code }))

  async function send({ chat, ...order }) {
    if (!isId(String(chat))) return
    const body = JSON.stringify(order)
    const sig = base64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, secret, new TextEncoder().encode(`${chat}\n${body}`)))
    const list = [...(orders.get(chat) ?? []).filter(o => now() - o.at < ORDER_MS), { at: now(), body, sig }]
    orders.set(chat, list)
    await db.doc(`orders/${chat}`).set({ list })
    sent += 1
    tell()
  }

  async function forget() {
    for (const [id, row] of rows) {
      if (now() - row.savedAt < FORGET_MS) continue
      rows.delete(id)
      await db.doc(`orders/${id}`).delete()
      await db.doc(`chats/${id}`).delete()
    }
  }

  let isLooking = false
  return {
    async tick() {
      if (isLooking) return
      isLooking = true
      try {
        for (const f of (await fs.readdir(INBOX)).filter(f => f.isFile && f.name.endsWith('.json')).sort((a, b) => (a.name < b.name ? -1 : 1))) {
          const order = await fs.readFile(`${INBOX}/${f.name}`, 'utf8').then(JSON.parse).catch(() => null)
          // Gone before it is sent: a press counts once.
          await fs.rm(`${INBOX}/${f.name}`, { force: true })
          if (order) await send(order)
        }
        if (now() - beatAt >= BEAT_MS) {
          beatAt = now()
          await put(ALIVE, { at: beatAt })
          for (const id of new Set([...rows.keys(), ...written.keys()])) await next(() => show(id, true))
          await forget()
          tell()
        }
      } catch (error) {
        onChange({ error: String(error?.message ?? error) })
      } finally {
        isLooking = false
      }
    },
    settled: () => queue,
    stop() {
      stopKey()
      stopChats()
    },
  }
}
