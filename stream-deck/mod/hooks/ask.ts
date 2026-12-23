import type { EngineInterface, On, PermissionRequestDecision } from 'claude-code'

import { closeDeck, deckQuestions, isDeckOn, isDialogUp, offerDeck, readDeckAnswers } from './deck'

// Claude waits for a permission or an answer: the Stream Deck may give it. The app's own dialog stays up;
// whichever is answered first counts.

// The keys show the whole call or none of it: nobody should allow what they cannot read.
const MAX_CHARS = 1500
// Answered in dialogs of their own (a plan, a goal), or by the app alone.
const OWN_DIALOG = /^(AskUserQuestion|ExitPlanMode|EnterPlanMode|ProposeGoal|mcp__claude-code-remote__.*)$/
// Calls to the person's own devices: the engine takes no mod's yes for them.
const DEVICE = /^mcp__(remote-devices|claude-in-chrome)__/

// The app shows its dialog beside this hook, except for an ask another mod makes: that one it holds back until
// the hook is done, and the person would wait in front of nothing.
const DIALOG_MS = 3_000

type Args = Record<string, unknown>
const argsOf = (input: unknown): Args => (typeof input === 'object' && input !== null ? (input as Args) : {})

// Characters that hide or reorder text are written out, so the keys read as the call runs.
const plain = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

// Every argument of the call, a lone command without its name.
export function askText(input: unknown) {
  const { description: _, ...args } = argsOf(input)
  const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1))
  const rows = Object.entries(args)
  if (rows.length === 1 && rows[0]![0] === 'command') return plain(show(rows[0]![1]))
  return plain(rows.map(([name, v]) => `${name}: ${show(v)}`).join('\n'))
}

// Whether a key may answer for this call; `isWindows`: PowerShell elsewhere runs on the person's computer.
export function isAnswerable(tool: string, input: unknown, isWindows: boolean) {
  if (OWN_DIALOG.test(tool) || DEVICE.test(tool) || '_host' in argsOf(input)) return false
  if (tool === 'PowerShell' && !isWindows) return false
  return askText(input).length <= MAX_CHARS
}

type Request = { tool_name: string; tool_input: unknown; agent_id?: string; agent_type?: string; permission_suggestions?: unknown[] }
const open = new Map<string, { tool: string; by: string | undefined; input: Args; settle: (value?: string) => void }>()
let count = 0

// The dialog in the app was answered: with the call's own arguments it ran or was refused.
function askOver(e: { tool: string; agentId?: string }) {
  for (const a of open.values()) {
    if (a.tool === e.tool && a.by === e.agentId && Object.entries(a.input).every(([name, v]) => JSON.stringify((e as Args)[name]) === JSON.stringify(v))) a.settle()
  }
}
export function dropAsks() {
  for (const a of open.values()) a.settle()
}

// A hook has 10 to 40 seconds of its own, and a person may take longer. That clock stands still while a call of the
// engine's is in flight: a child process that does nothing is one, for as long as the ask is open.
async function hold<T>($: EngineInterface, pressed: Promise<T>): Promise<T> {
  const isWindows = /^[A-Za-z]:/.test($.plugin.root)
  const argv = isWindows ? ['waitfor.exe', '/t', '86400', `ClaudeDeck${crypto.randomUUID().replace(/-/g, '')}`] : ['sleep', '86400']
  const child = $.process.spawn({ argv })
  try {
    await Promise.race([pressed, child.next()])
  } catch {
    // Without it the ask can be answered for the hook's own time.
  } finally {
    void child.return(undefined as never).catch(() => {})
  }
  return pressed
}

// Resolves with the decision made on the Stream Deck, or with the answer as it came; it never throws.
async function askDeck<A extends { decision?: PermissionRequestDecision }>($: EngineInterface, e: Request, answer: A): Promise<A> {
  if (!(await isDeckOn())) return answer
  const questions = e.tool_name === 'AskUserQuestion' ? deckQuestions(e.tool_input) : null
  if (!questions && !isAnswerable(e.tool_name, e.tool_input, /^[A-Za-z]:/.test($.plugin.root))) return answer
  const input = argsOf(e.tool_input)
  const always = e.permission_suggestions ?? []
  count += 1
  const key = `ask-${count}`
  let id = key
  try {
    id = `${(await $.clock.now()).toString(36)}-${crypto.randomUUID()}`
    const pressed = new Promise<string | undefined>(resolve => open.set(key, { tool: e.tool_name, by: e.agent_id, input, settle: resolve }))
    const explain = typeof input.description === 'string' ? plain(input.description).slice(0, 200) : ''
    const by = e.agent_id ? { by: e.agent_type || 'Agent' } : {}
    const settle = (value: string) => open.get(key)?.settle(value)
    void (questions
      ? offerDeck($, { id, kind: 'question', tool: e.tool_name, text: questions.map(q => q.question).join('\n'), ...by, questions }, v => readDeckAnswers(v, questions) !== null, settle)
      : offerDeck(
          $,
          { id, kind: 'permission', tool: e.tool_name, text: askText(input), ...by, ...(explain ? { explain } : {}), ...(always.length > 0 ? { canAlways: true } : {}) },
          v => v === 'allow' || v === 'deny' || (v === 'always' && always.length > 0),
          settle,
        ))
    $.clock.after(DIALOG_MS, () => {
      if (!isDialogUp()) open.get(key)?.settle()
    })
    const value = await hold($, pressed)
    if (value === undefined) return answer
    const decide = (decision: unknown) => ({ ...answer, decision: decision as PermissionRequestDecision })
    if (questions) {
      const given = readDeckAnswers(value, questions)!
      return decide({ behavior: 'allow', updatedInput: { ...input, answers: Object.fromEntries(questions.map((q, i) => [q.question, given[i]!])) } })
    }
    if (value === 'deny') return decide({ behavior: 'deny', message: 'The person declined this call.' })
    return decide({ behavior: 'allow', ...(value === 'always' ? { updatedPermissions: always } : {}) })
  } catch {
    return answer
  } finally {
    open.delete(key)
    void closeDeck($, id).catch(() => {})
  }
}

export function registerAsks(on: On) {
  on('classic.PermissionRequest', async ($, e, next) => {
    const answer = await next(e)
    // Answered beneath, by a rule or a settings hook: nothing is in front of the person.
    return answer.decision ? answer : askDeck($, e, answer)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const r = await next(e)
    // A call another mod makes is none the person was asked about.
    if (next.origin.plugin === 'engine') askOver(e)
    return r
  }).catch(($, e, next) => next(e))
}
