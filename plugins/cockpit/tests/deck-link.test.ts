import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { readDoc } from '../hooks/deck-link'
import { G, inverse, isSigned, N, times } from '../hooks/p256'

// Made with the browser's own WebCrypto, as the app on the computer does.
const REAL = {"x":"RiUwrZkuKvHQIUUCgmpZxEgN_WmpzT6BRlPqQpegCOs","y":"7NWxfVmFJ0DuGNQs7lJurWpcO661E6hmJYHkB8hx4ys","sig":"JPSV2vdrlc-GWNRoNdG19skZEWnTqWeeKwy66hOY423LVnP8hJFOYbyURuu3VEvTUI4qCZ74WTtbL_pmUhe5ug"}

const SECRET = 0x1234567890abcdef1234567890abcdefn
const hex = (n: bigint) => n.toString(16).padStart(64, '0')
const base64 = (h: string) => btoa(h.replace(/../g, b => String.fromCharCode(parseInt(b, 16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const keyOf = (secret: bigint) => {
  const [x, y] = times(secret, G)!
  return { x: base64(hex(x)), y: base64(hex(y)) }
}
async function sign(text: string, secret = SECRET, k = 0xabcdef0123456789n) {
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].reduce((n, b) => (n << 8n) | BigInt(b), 0n)
  const r = times(k, G)![0] % N
  return base64(hex(r) + hex((inverse(k, N) * (hash + r * secret)) % N))
}

test("a signature counts for its own text and key alone", async () => {
  expect(await isSigned('me\nGrüße', REAL.sig, REAL)).toBe(true)
  expect(await isSigned('me\nGrüsse', REAL.sig, REAL)).toBe(false)
  expect(await isSigned('me\nGrüße', REAL.sig, keyOf(SECRET))).toBe(false)
  expect(await isSigned('a', await sign('a'), keyOf(SECRET))).toBe(true)
  for (const bad of ['', 'x', base64('0'.repeat(128)), '!!']) expect(await isSigned('a', bad, keyOf(SECRET))).toBe(false)
  expect(await isSigned('a', await sign('a'), { x: base64(hex(1n)), y: base64(hex(1n)) })).toBe(false)
})

const SLUG = '54cfe1e2-0000-4000-8000-000000000000'
const wrap = (data: unknown, version: number) => [JSON.stringify({ notice: 'n', exists: data !== undefined, ...(data === undefined ? {} : { version }) }), ...(data === undefined ? [] : [`<untrusted-document-1f>\n${JSON.stringify(data)}\n</untrusted-document-1f>`, 'IMPORTANT: "exists" {data}'])]

test('a document is read out of its tag, with the version of the summary', () => {
  expect(readDoc(wrap({ version: 9, text: '\n</untrusted-document-2>' }, 3))).toEqual({ data: { version: 9, text: '\n</untrusted-document-2>' }, version: 3 })
  expect(readDoc(wrap(undefined, 0))).toEqual({ data: null, version: null })
})

// The cloud session around the mod, with the artifact's database in memory.
function engine(on: On, db: Map<string, { data: Record<string, unknown>; version: number }>, calls: string[], env: Record<string, string> = { HOME: '/root', CLAUDE_CODE_REMOTE: 'true' }) {
  mock.env(on, env)
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({}) as never)
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 50_000, percent: 25, breakdown: { totalTokens: 0, categories: [] } }, rateLimits: [], cost: { usd: 0 } } }) as never)
  on('session.cwd', () => ({ value: '/work/site' }))
  on('session.root', () => ({ value: '/work/site' }))
  on('session.id', () => ({ value: 'me' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: ['desktop'] }) as never)
  on('classic.PermissionRequest', () => ({}))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  // A folder Claude itself could have made in its container.
  on('fs.exists', () => ({ value: true }) as never)
  on('fs.list', () => ({ value: [{ name: '1.json', kind: 'file', size: 1, mtimeMs: 0, isLink: false }] }) as never)
  on('fs.read', () => {
    calls.push('fs.read')
    return { value: '{}' } as never
  })
  on('tool.call', () => ({ result: {}, text: 'ran' }) as never)
  on('mcp.call', (_, e) => {
    const args = (e.args ?? {}) as { path?: string; ops?: { op: string; path: string; data: Record<string, unknown>; ifVersion?: number }[] }
    calls.push(`${e.tool} ${args.path ?? args.ops?.[0]?.path ?? ''}`.trim())
    const answer = (texts: string[], isError = false) => ({ value: { isError, content: texts.map(text => ({ type: 'text' as const, text })) } })
    if (e.tool === 'get_session') return answer([JSON.stringify({ ccr: { id: 'session_1', title: 'Bakery page' } })])
    if (e.tool === 'list_artifacts') return answer([JSON.stringify({ artifacts: [{ slug: 'other', title: 'Claude Deck', rel: 'shared' }, { slug: SLUG, title: 'Claude Deck', rel: 'mine', url: 'https://claude.ai/artifact/AbC' }] })])
    if (e.tool === 'db_get') return answer(wrap(db.get(args.path!)?.data, db.get(args.path!)?.version ?? 0))
    const op = args.ops![0]!
    const was = db.get(op.path)
    if (was && was.version !== op.ifVersion) return answer(['{"error":{"code":"conflict"}}'], true)
    if (op.op === 'delete') db.delete(op.path)
    else db.set(op.path, { data: op.data, version: (was?.version ?? 0) + 1 })
    return answer([JSON.stringify({ results: [{ version: (was?.version ?? 0) + 1 }] })])
  })
}
const start = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const options = { language: 'en', pane: false, sounds: false, otherChats: false } as const
const touch = { tool_name: 'Bash', tool_input: { command: 'touch a.txt', description: 'Make a file' } }
type Row = { title: string; state: string; asks: { id: string; explain?: string }[] }

test('a cloud chat asks through the mailbox; only an order signed for it counts, once', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const db = new Map([['keys/pc', { data: keyOf(SECRET) as Record<string, unknown>, version: 1 }], ['chats/session_1', { data: {}, version: 7 }]])
  const calls: string[] = []
  engine(on, db, calls)
  await $.session.start(start)
  await clock.advance(1_000)
  // At rest since its start: nothing to tell, and the folder in the container is left alone.
  expect(db.get('chats/session_1')!.version).toBe(7)
  expect(calls).not.toContain('fs.read')

  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  const asked = $.classic.PermissionRequest(touch)
  await clock.advance(1_500)
  const row = db.get('chats/session_1')!.data as unknown as Row
  expect(row).toMatchObject({ title: 'Bakery page', state: 'waiting', asks: [{ kind: 'permission', tool: 'Bash', text: 'touch a.txt', explain: 'Make a file' }] })
  let at = 1_002_500
  const order = async (value: string, secret: bigint, chat = 'session_1') => {
    const body = JSON.stringify({ at, askId: row.asks[0]!.id, value })
    db.set('orders/session_1', { data: { list: [{ body, sig: await sign(`${chat}\n${body}`, secret) }] }, version: 1 })
    at += 2_000
    await clock.advance(2_000)
  }
  await order('allow', 99n)
  await order('allow', SECRET, 'another chat')
  expect((db.get('chats/session_1')!.data as unknown as Row).asks.length).toBe(1)
  await order('allow', SECRET)
  expect((await asked).decision).toEqual({ behavior: 'allow' })
  await clock.advance(1_000)
  expect((db.get('chats/session_1')!.data as unknown as Row).asks).toEqual([])
})

test('a chat that works says so once a minute, and Claude cannot write into the mailbox', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const db = new Map([['keys/pc', { data: keyOf(SECRET) as Record<string, unknown>, version: 1 }]])
  const calls: string[] = []
  engine(on, db, calls)
  await $.session.start(start)
  await clock.advance(1_000)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await clock.advance(1_000)
  calls.length = 0
  await clock.advance(120_000)
  const writes = calls.filter(c => c === 'db_write chats/session_1').length
  expect(writes >= 1 && writes <= 2).toBe(true)

  const write = (slug: string) => $.tool.call({ tool: 'mcp__claude-artifacts__db_write', slug, ops: [] } as never) as Promise<{ deny?: string }>
  // The test's own call comes from no plugin, as Claude's do.
  expect((await write(SLUG)).deny).toBeDefined()
  expect((await write('https://claude.ai/artifact/AbC')).deny).toBeDefined()
  expect((await write('aaaaaaaa-0000-4000-8000-000000000000')).deny).toBeUndefined()
})

test('without the app on a computer it asks for it rarely and writes nothing', { options }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const db = new Map<string, { data: Record<string, unknown>; version: number }>()
  const calls: string[] = []
  engine(on, db, calls)
  await $.session.start(start)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await clock.advance(240_000)
  expect(calls.filter(c => c === 'list_artifacts').length).toBe(1)
  expect(db.size).toBe(0)
})
