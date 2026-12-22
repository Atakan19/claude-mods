import type { EngineInterface, On, SessionUsage, TurnCompleteInput } from 'claude-code'

import type { Env, GitFile, Live, Turn } from '../types'
import { cacheLeft, cacheTtlMs, k, modelName, span } from './format'
import { retitlePane, startPane } from './pane'
import { clearDonePlan, LIST_TOOLS, nudgeIfStuck, startPlanTool } from './plan'
import { FOLD_MS } from './progress'
import { askOver } from './ask'
import { oneLine, sumUp } from './brief'
import { dropCard, showCard } from './cards'
import { forgetWrap, noteOwnText, offerWrap, startChats } from './chats'
import { deckTurnEnd, deckTurnStart, startDeck } from './deck'
import { handoffAfterTurn, startHandoff } from './handoff'
import { chooseLang, setLang, t } from './i18n'
import { play } from './sound'
import { addActivity, addEvent, addGoal, addShell, addSubchat, addTouch, setSubchatStates, addTurn, endGoals, bumpTick, countAgent, dropDoneCrew, endShells, countIdle, getCrew, getLive, setEnv, setLive, setRunning, upsertCrew } from './state'

type Reading = Pick<SessionUsage, 'context' | 'rateLimits' | 'cost'>

const ALERT = { done: () => t().done, decision: () => t().decision, error: () => t().failed } as const

const base = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path

// One git call; empty when it fails. Only the end is trimmed: porcelain lines start with a space.
async function git($: EngineInterface, cwd: string, args: string[]) {
  const r = await $.process.run(['git', '--no-optional-locks', '-C', cwd, ...args], { timeoutMs: 3000 }).catch(() => null)
  return r?.exitCode === 0 ? r.stdout.trimEnd() : ''
}

// The changed files: status letters from porcelain, line counts from numstat.
function filesOf(status: string, numstat: string): GitFile[] {
  const counts = new Map<string, [number, number]>()
  for (const line of numstat.split('\n')) {
    const [a, d, p] = line.split('\t')
    if (p) counts.set(p.replace(/^.* => /, ''), [Number(a) || 0, Number(d) || 0])
  }
  return status
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const code = line.slice(0, 2)
      const path = line.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, '')
      const [added, removed] = counts.get(path) ?? [0, 0]
      const kind: GitFile['status'] = code === '??' ? '?' : code.includes('A') ? 'A' : code.includes('D') ? 'D' : code.includes('R') ? 'R' : 'M'
      return { path, status: kind, added, removed }
    })
}

// A new file's lines, as git counts them against an empty file; at most 20, so a big new folder stays quick.
async function newLines($: EngineInterface, cwd: string, files: GitFile[]) {
  for (const f of files.filter(f => f.status === '?').slice(0, 20)) {
    const r = await $.process.run(['git', '--no-optional-locks', '-C', cwd, 'diff', '--no-index', '--numstat', '--', '/dev/null', f.path], { timeoutMs: 3000 }).catch(() => null)
    const n = Number(r?.stdout.split('\t')[0])
    if (Number.isFinite(n)) f.added = n
  }
  return files
}

// The folder, the repository as owner/name, the branch git is on, how far it is from the main branch and the files changed.
async function readEnv($: EngineInterface): Promise<Env> {
  const cwd = await $.session.cwd()
  const repo = await $.session.repo().catch(() => null)
  const none = { folder: base(cwd), repo: '', branch: '', isGithub: false, base: '', ahead: 0, behind: 0, changed: 0, added: 0, removed: 0, commits: [], unpushed: null, files: [] }
  if (!repo) return none
  // The remote's main branch if it names one, else the first of origin/main, main, master that exists.
  let main = await git($, cwd, ['rev-parse', '--abbrev-ref', 'origin/HEAD'])
  for (const name of ['origin/main', 'main', 'master']) if (!main && (await git($, cwd, ['rev-parse', '--verify', '--quiet', name]))) main = name
  const [behind, ahead] = (await git($, cwd, ['rev-list', '--left-right', '--count', `${main}...HEAD`])).split(/\s+/).map(Number)
  // -uall: a new folder's files one by one, not the folder as one entry
  const status = await git($, cwd, ['status', '--porcelain', '--untracked-files=all'])
  // "3 files changed, 120 insertions(+), 40 deletions(-)"
  const stat = await git($, cwd, ['diff', '--shortstat', 'HEAD'])
  const numstat = await git($, cwd, ['diff', '--numstat', 'HEAD'])
  // hash, subject and age, split by tabs
  // each commit's line starts with @@, its --shortstat line follows
  const log = await git($, cwd, ['log', '-3', '--shortstat', '--format=@@%h%x09%s%x09%cr'])
  const unpushed = await git($, cwd, ['rev-list', '--count', '@{u}..HEAD'])
  return {
    ...none,
    repo: repo.remote?.match(/([^/:]+\/[^/]+?)(\.git)?$/)?.[1] ?? base(repo.root),
    branch: await git($, cwd, ['branch', '--show-current']),
    isGithub: /github\.com/.test(repo.remote ?? ''),
    base: main.replace(/^origin\//, ''),
    ahead: ahead || 0,
    behind: behind || 0,
    changed: status ? status.split('\n').length : 0,
    added: Number(/(\d+) insertion/.exec(stat)?.[1] ?? 0),
    removed: Number(/(\d+) deletion/.exec(stat)?.[1] ?? 0),
    commits: log
      .split('@@')
      .filter(Boolean)
      .map(block => {
        const [head = '', ...rest] = block.split('\n')
        const [hash = '', subject = '', age = ''] = head.split('\t')
        const stat = rest.join(' ')
        const num = (re: RegExp) => Number(re.exec(stat)?.[1] ?? 0)
        return { hash, subject, age, files: num(/(\d+) files? changed/), added: num(/(\d+) insertion/), removed: num(/(\d+) deletion/) }
      }),
    unpushed: unpushed === '' ? null : Number(unpushed),
    files: await newLines($, repo.root, filesOf(status, numstat)),
  }
}

// A file a tool read or changed, by its path only: the Dateien tab lists them.
const TOUCH: Record<string, 'read' | 'edit'> = { Read: 'read', Edit: 'edit', Write: 'edit', NotebookEdit: 'edit' }
// Lines in a string the tool was handed: only counted, never kept.
const linesIn = (s: unknown) => (typeof s === 'string' && s !== '' ? s.split('\n').length : 0)
type ToolArgs = { file_path?: unknown; notebook_path?: unknown; old_string?: unknown; new_string?: unknown; content?: unknown; new_source?: unknown }
async function noteTouch($: EngineInterface, tool: string, args: ToolArgs, agentId: string | undefined) {
  const kind = TOUCH[tool]
  const file = args.file_path ?? args.notebook_path
  if (!kind || typeof file !== 'string') return
  const cwd = (await $.session.cwd()).replace(/\\/g, '/').replace(/\/$/, '')
  const p = file.replace(/\\/g, '/')
  const rel = p.toLowerCase().startsWith(`${cwd.toLowerCase()}/`) ? p.slice(cwd.length + 1) : p
  const at = await $.clock.now()
  await addTouch($, rel, kind, at)
  const added = tool === 'Write' ? linesIn(args.content) : tool === 'NotebookEdit' ? linesIn(args.new_source) : linesIn(args.new_string)
  const removed = tool === 'Edit' ? linesIn(args.old_string) : 0
  await addActivity($, { at, path: rel, kind: tool === 'Write' ? 'write' : kind, added, removed, ...(agentId !== undefined ? { by: agentId } : {}) })
}

// Reads the repository and stores it; never throws.
async function refreshEnv($: EngineInterface) {
  try {
    await setEnv($, await readEnv($))
  } catch {}
}

// A command Claude sent to the background gets a branch of its own; its description names it.
async function noteShell($: EngineInterface, description: string | undefined, id: string | undefined) {
  if (!id) return
  await addShell($, { id, title: description || 'Shell', startedAt: await $.clock.now(), endedAt: null })
}

// The sound when it is on, and a toast too: the person may have no speakers on.
export function alert($: EngineInterface, kind: keyof typeof ALERT, sounds: boolean, toasts: boolean, text = ALERT[kind]()) {
  if (sounds) play($, kind)
  if (toasts) $.ui.toast(text, { timeoutMs: 10_000 })
}

// This chat's own turn is over: the toast says so, after a long turn with Haiku's sentence on what came of it.
// A failed one stays at the foot of the pane with its reason, to go on from there.
const OWN_CARD = 'own'
const LONG_TURN_MS = 30_000
async function sayEnd($: EngineInterface, e: TurnCompleteInput, sounds: boolean, toasts: boolean, otherChats: boolean) {
  if (e.reason !== 'answer') {
    const why = e.reason === 'refusal' ? e.refusal.explanation || t().cardRefused : e.answer.trim() || t().cardError
    const isInView = await showCard($, { id: OWN_CARD, kind: 'failed', title: t().failed, text: oneLine(why, 160), canRetry: true, at: await $.clock.now() }).catch(() => false)
    return alert($, 'error', sounds, toasts && !isInView)
  }
  if (sounds) play($, 'done')
  const text = e.durationMs < LONG_TURN_MS || e.answer.trim() === '' ? '' : await sumUp($, e.answer).catch(() => '')
  alert($, 'done', false, toasts, text ? `${t().done}: ${text}` : t().done)
  if (text && otherChats) await noteOwnText($, text)
}

// What fills the context, counted locally ('summary': no request is made).
async function countContext($: EngineInterface) {
  const u = await $.session.usage({ breakdown: 'summary' }).catch(() => null)
  return { total: u?.context.breakdown?.totalTokens, parts: partsOf(u) }
}
function partsOf(u: SessionUsage | null): Partial<Live> {
  const rows = u?.context.breakdown?.categories.filter(c => c.kind === 'used' && c.tokens > 0) ?? []
  return rows.length > 0 ? { ctxParts: rows.sort((a, b) => b.tokens - a.tokens).map(c => ({ name: c.name, tokens: c.tokens })) } : {}
}

async function apply($: EngineInterface, u: Reading, toasts: boolean, extra: Partial<Live> = {}) {
  const prev = await getLive($)
  // After /compact or /clear the engine has no figure until the next reply; the local count stands in,
  // else the band would keep the old size.
  const counted = u.context.tokens === undefined && (prev?.ctxTokens ?? 0) > 0 ? await countContext($) : null
  const tokens = u.context.tokens ?? counted?.total
  const limits = u.rateLimits.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt }))
  const five = limits.find(l => l.kind === 'five_hour')
  const prevFive = prev?.limits.find(l => l.kind === 'five_hour')
  if (toasts && five && five.percentUsed >= 90 && (prevFive?.percentUsed ?? 0) < 90) {
    $.ui.toast(t().fiveHourAt(Math.round(five.percentUsed)))
  }
  await setLive($, p => ({
    ...p,
    ctxTokens: tokens ?? p?.ctxTokens ?? 0,
    ctxWindow: u.context.window,
    ctxPercent: u.context.percent ?? (counted?.total !== undefined && u.context.window > 0 ? Math.min(100, Math.round((100 * counted.total) / u.context.window)) : (p?.ctxPercent ?? 0)),
    costUsd: u.cost?.usd ?? p?.costUsd ?? 0,
    limits: limits.length > 0 ? limits : (p?.limits ?? []),
    model: p?.model ?? '',
    lastRequestAt: p?.lastRequestAt ?? 0,
    ...counted?.parts,
    ...extra,
  }))
}

// Reads the context again once a command changed it. The new conversation stands only after the hook that
// saw the change has returned, hence the wait; the second read catches a slow swap.
function recount($: EngineInterface, toasts: boolean) {
  for (const ms of [300, 2000]) $.clock.after(ms, () => void $.session.usage().then(u => apply($, u, toasts)).catch(() => {}))
}

// The app's notes about the sessions this one started: "… (local_…) finished a turn", "name = local_… (idle)".
// The only word a mod gets of another session's state, read from the notes' text: a changed wording reads as
// nothing, and a session the person drives themself is not reported here.
const RESTING = new Set(['idle', 'stopped', 'archived', 'deleted', 'failed', 'done'])
export function subchatStates(text: string): Map<string, boolean> {
  const states = new Map<string, boolean>()
  for (const m of text.matchAll(/\((local_[0-9a-f-]{36})\)[^\n]*?(finished a turn|was stopped|was deleted|failed)/g)) states.set(m[1]!, false)
  for (const m of text.matchAll(/= (local_[0-9a-f-]{36}) \((\w+)/g)) states.set(m[1]!, !RESTING.has(m[2]!))
  return states
}

// The one source every part draws from: usage, turns, running tools and agents.
export function registerData(on: On, toasts: boolean, pane: boolean, sounds: boolean, language: unknown, planTool = false, handoffAt = 0, otherChats = false, deck = false) {
  let turnStart = { ctx: 0, cost: 0, tools: 0, prompt: '' }
  let cacheWarned = false

  on('session.start', async ($, e, next) => {
    // Until the first turn names the model, the settings' choice ("opus") stands in; their
    // `language` sets the cockpit's, unless its own option names one.
    const settings = await $.settings.read().catch(() => ({}) as Record<string, unknown>)
    const model = settings.model
    setLang(chooseLang(language, settings.language))
    const known = (await getLive($))?.model
    await apply($, await $.session.usage(), toasts, known || typeof model !== 'string' ? {} : { model })
    $.clock.every(30_000, () => {
      void (async () => {
        await bumpTick($)
        const l = await getLive($)
        if (!toasts || !l || cacheWarned || cacheTtlMs(l) <= 5 * 60e3) return
        const left = cacheLeft(l, await $.clock.now())
        if (left !== null && left > 0 && left <= 5 * 60e3) {
          cacheWarned = true
          $.ui.toast(t().cacheSoon(span(left), k(l.ctxTokens)))
        }
      })().catch(() => {})
    })
    if (pane) await startPane($)
    if (planTool) await startPlanTool($).catch(() => {})
    if (handoffAt > 0) await startHandoff($).catch(() => {})
    if (otherChats) startChats($, sounds, toasts)
    if (deck) await startDeck($)
    // In the background: a slow repository must not hold up the session's start.
    void refreshEnv($)

    return next(e)
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const r = await next(e)
    try {
      if (e.agentId === undefined && !('deny' in r) && !r.isError) await noteShell($, e.description, r.result?.backgroundTaskId)
    } catch {}
    return r
  })

  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const r = await next(e)
    try {
      if (e.agentId === undefined && !('deny' in r) && !r.isError) await noteShell($, e.description, r.result?.backgroundTaskId)
    } catch {}
    return r
  })

  // The desktop app's own sessions, started from this one: only their title is read.
  on('tool.call', { tool: /^mcp__ccd_session__start_session$/ }, async ($, e, next) => {
    const r = await next(e)
    try {
      const title = (e as { title?: unknown }).title
      if (e.agentId === undefined && !('deny' in r) && !r.isError && typeof title === 'string') {
        const model = (e as { model?: unknown }).model
        // The answer names the new session ("session_id: local_…"); an offer the person has not taken names none.
        const id = JSON.stringify(r.result ?? '').match(/local_[0-9a-f-]{36}/)?.[0]
        await addSubchat($, { title, at: await $.clock.now(), model: typeof model === 'string' ? model : (await getLive($))?.model, ...(id ? { id, active: true } : {}) })
      }
    } catch {}
    return r
  })

  // The app's notes on the subchats come in as injected messages too; read, passed on untouched.
  on('prompt.attachment', async ($, e, next) => {
    try {
      await setSubchatStates($, subchatStates(e.text))
    } catch {}
    return next(e)
  })

  // At each stop the engine says what still runs in the background and at which effort it worked.
  on('classic.Stop', async ($, e, next) => {
    try {
      if (!e.agent_id) {
        const now = await $.clock.now()
        await endShells($, (e.background_tasks ?? []).filter(t => t.type === 'shell').map(t => t.id), now)
        const level = e.effort?.level
        if (level && (await getLive($))?.effort !== level) {
          await setLive($, p => (p ? { ...p, effort: level } : p) as Live)
          await retitlePane($).catch(() => {})
        }
      }
    } catch {}
    return next(e)
  })

  // A compaction: noted with the size it started from. `precompute` only prepares one and changes nothing yet.
  on('session.compact', async ($, e, next) => {
    const before = (await getLive($))?.ctxTokens ?? 0
    const r = await next(e)
    try {
      if (e.agentId === undefined && e.trigger !== 'precompute' && r.skip === undefined) {
        recount($, toasts)
        await addEvent($, { at: await $.clock.now(), kind: 'compact', note: t().compactBy(e.trigger === 'manual', k(before)) })
      }
    } catch {}
    return r
  })

  // /clear, /resume, /rewind and /branch swap the conversation, /model its window.
  on('session.load', async ($, e, next) => {
    const r = await next(e)
    if (r.skip === undefined) recount($, toasts)
    return r
  })
  on('classic.PostModelSwitch', async ($, e, next) => {
    if (!e.agent_id) recount($, toasts)
    return next(e)
  })

  // Goals: the person's /goal (clear ends them) and the ones Claude proposed that were set.
  on('command.run', { command: 'goal' }, async ($, e, next) => {
    const r = await next(e)
    try {
      const text = e.args.trim()
      const now = await $.clock.now()
      if (/^(clear|stop|off|reset)$/i.test(text)) await endGoals($, now)
      else if (text !== '') await addGoal($, { condition: text.slice(0, 200), at: now, by: 'you', endedAt: null })
    } catch {}
    return r
  })
  // Not in every build's tool types, so matched by pattern and read with a check.
  on('tool.call', { tool: /^ProposeGoal$/ }, async ($, e, next) => {
    const r = await next(e)
    try {
      const condition = (e as { condition?: unknown }).condition
      if (e.agentId === undefined && !('deny' in r) && !r.isError && typeof condition === 'string') {
        await addGoal($, { condition: condition.slice(0, 200), at: await $.clock.now(), by: 'claude', endedAt: null })
      }
    } catch {}
    return r
  })

  on('session.measure', async ($, e, next) => {
    await apply($, e, toasts)

    return next(e)
  })

  // A subagent gets its strip when it is spawned; engine forks (compaction) stay out.
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    try {
      if ('agentId' in r && r.agentId && e.subagentType !== 'fork') {
        const now = await $.clock.now()
        // A batch folded away makes room for the next one.
        await dropDoneCrew($, now - FOLD_MS)
        const known = (await getCrew($)).some(a => a.id === r.agentId)
        await upsertCrew($, {
          id: r.agentId,
          description: e.description || e.subagentType,
          // The task's opening, for the Agents tab.
          task: e.prompt.split('\n').find(line => line.trim() !== '')?.trim().slice(0, 120) ?? '',
          type: e.subagentType,
          state: 'running',
          tool: 'Starting',
          endedAt: null,
          model: r.model,
          ...(known ? {} : { startedAt: now }),
        })
        if (!known) await countAgent($)
      }
    } catch {}
    return r
  })

  // Each request says what it runs on: the resolved model and its effort. The main loop's
  // replaces the settings' guess at once, so a session started on Sonnet does not read "Opus".
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) await apply($, await $.session.usage(), toasts).catch(() => {})
    if (e.agentId === undefined && e.model) {
      const prev = await getLive($)
      const effort = e.effort !== undefined ? String(e.effort) : prev?.effort
      if (prev && (prev.model !== e.model || prev.effort !== effort)) {
        if (prev.model.startsWith('claude-') && prev.model !== e.model) await addEvent($, { at: await $.clock.now(), kind: 'model', note: `${modelName(prev.model)} → ${modelName(e.model)}` })
        await setLive($, p => ({ ...(p ?? prev), model: e.model, ...(effort !== undefined ? { effort } : {}) }))
        await retitlePane($).catch(() => {})
      }
    } else if (e.agentId !== undefined && (await getCrew($)).some(a => a.id === e.agentId)) {
      await upsertCrew($, { id: e.agentId, model: e.model, ...(e.effort !== undefined ? { effort: String(e.effort) } : {}) })
    }
    return yield* next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    forgetWrap()
    deckTurnStart($, e.turnId)
    await dropCard($, OWN_CARD)
    const l = await getLive($)
    turnStart = { ctx: l?.ctxTokens ?? 0, cost: l?.costUsd ?? 0, tools: 0, prompt: e.text.split('\n')[0]!.trim().slice(0, 80) }
    await setRunning($, { tools: 0 })
    if (e.text !== '') await clearDonePlan($)
    await setSubchatStates($, subchatStates(e.text))

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    // A call a mod makes is none of Claude's work: not counted.
    if (next.origin.plugin !== 'engine') return next(e)
    const agentId = e.agentId
    const isCrew = agentId !== undefined && (await getCrew($)).some(a => a.id === agentId)
    if (agentId === undefined) {
      turnStart.tools += 1
      await setRunning($, { tools: turnStart.tools })
      if (!LIST_TOOLS.has(e.tool)) await countIdle($)
    } else if (isCrew) {
      const before = (await getCrew($)).find(a => a.id === agentId)?.tools ?? 0
      await upsertCrew($, { id: agentId, state: 'running', tool: e.tool, tools: before + 1 })
    }
    const r = await next(e)
    // Past a permission dialog the tool ran: the strip is no longer waiting. Caught here, so
    // the .catch below never runs the tool a second time.
    try {
      await askOver($, e)
      if (!('deny' in r) && !r.isError) await noteTouch($, e.tool, e as ToolArgs, agentId)
      if (isCrew && (await getCrew($)).find(a => a.id === agentId)?.state === 'waiting') {
        await upsertCrew($, { id: agentId, state: 'running', tool: e.tool })
      }
      // A step left hanging: one line for Claude after this result.
      const nudge = agentId === undefined && !('deny' in r) && !LIST_TOOLS.has(e.tool) ? await nudgeIfStuck($) : null
      if (nudge && !('deny' in r)) return { ...r, context: [...(r.context ?? []), nudge] }
    } catch {}

    return r
  })
    // A counting failure must never hold up the tool call itself.
    .catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      const id = e.agentId
      if ((await getCrew($)).some(a => a.id === id)) {
        const now = await $.clock.now()
        const isFailed = e.reason !== 'answer'
        await upsertCrew($, { id, state: isFailed ? 'error' : 'done', tool: e.reason === 'aborted' ? 'Stopped' : isFailed ? 'Failed' : 'Done', endedAt: now })
        // Drawn once more when a finished batch folds away.
        $.clock.after(FOLD_MS + 100, () => void bumpTick($).catch(() => {}))
      }
      return next(e)
    }
    deckTurnEnd($, e)
    if (otherChats && e.reason === 'answer') void offerWrap($).catch(() => {})
    if (!e.isAborted) void sayEnd($, e, sounds, toasts, otherChats).catch(() => {})
    await apply($, await $.session.usage(), toasts, {
      ...(await countContext($)).parts,
      lastRequestAt: await $.clock.now(),
      ...(e.usage ? { model: e.usage.model } : {}),
    })
    cacheWarned = false
    const l = await getLive($)
    await handoffAfterTurn($, e, l?.ctxTokens ?? 0, handoffAt, toasts).catch(() => {})
    const u = e.usage
    const prompt = u ? u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens : 0
    const turn: Turn = {
      at: await $.clock.now(),
      ...(turnStart.prompt ? { prompt: turnStart.prompt } : {}),
      answer: e.answer.trim(),
      seconds: Math.round(e.durationMs / 1000),
      tools: turnStart.tools,
      ctxDelta: (l?.ctxTokens ?? 0) - turnStart.ctx,
      costDelta: (l?.costUsd ?? 0) - turnStart.cost,
      cacheHit: u && prompt > 0 ? Math.round((100 * u.cache_read_input_tokens) / prompt) : 0,
    }
    await addTurn($, turn)
    await setRunning($, { tools: 0 })
    // The branch may have moved during the turn; read in the background, so the turn ends at once.
    void refreshEnv($)

    return next(e)
  })
}
