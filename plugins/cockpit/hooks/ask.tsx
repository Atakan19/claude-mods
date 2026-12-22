import type { EngineInterface, On } from 'claude-code'

import { noteOwnState } from './chats'
import { alert } from './data'
import { t } from './i18n'
import { getAsks, getCrew, setAsks, upsertCrew } from './state'

// Claude waits for the person: one toast says for what, and a permission prompt also gets a card beside the
// chat with Allow and Deny. The app's own dialog stays up; whichever is answered first counts.

const PREFIX = 'cockpit-ask-'
// A card shows the whole call or is not shown: nobody should allow what they cannot read.
const MAX_CHARS = 1500
// An ask a settings hook answers at once is over by then and raises no toast.
const SETTLE_MS = 400
const REPEAT_MS = 3000

// Answered in dialogs of their own (a choice, a plan, a goal), or by the app alone.
const OWN_DIALOG = /^(AskUserQuestion|ExitPlanMode|EnterPlanMode|ProposeGoal|mcp__claude-code-remote__.*)$/
// Calls to the person's own devices: the engine takes no mod's yes for them.
const DEVICE = /^mcp__(remote-devices|claude-in-chrome)__/
// Tools that ask in the app while they run, with no prompt in the session.
const ASKS_IN_APP = /^mcp__claude-code-remote__(request_computer_folder|confirm_repository_trust|request_credential|(create|update|switch)_environment)$/

type Args = Record<string, unknown>
const argsOf = (input: unknown): Args => (typeof input === 'object' && input !== null ? (input as Args) : {})

// Characters that hide or reorder text are written out, so the card reads as the call runs.
const plain = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

// Every argument of the call, a lone command without its name.
export function askText(input: unknown) {
  const { description: _, ...args } = argsOf(input)
  const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1))
  const rows = Object.entries(args)
  if (rows.length === 1 && rows[0]![0] === 'command') return plain(show(rows[0]![1]))
  return plain(rows.map(([name, v]) => `${name}: ${show(v)}`).join('\n'))
}

// Whether a card may answer for this call; `isWindows`: PowerShell elsewhere runs on the person's computer.
export function isAnswerable(tool: string, input: unknown, isWindows: boolean) {
  if (OWN_DIALOG.test(tool) || DEVICE.test(tool) || '_host' in argsOf(input)) return false
  if (tool === 'PowerShell' && !isWindows) return false
  return askText(input).length <= MAX_CHARS
}

// The toast's few words: the tool and the start of what it is about.
export function askLabel(tool: string, input: unknown) {
  const args = argsOf(input)
  const about = [args.description, args.command, args.file_path, args.url].find(v => typeof v === 'string')
  const line = plain(String(about ?? '').split('\n')[0]!.trim())
  return `${tool.replace(/^mcp__/, '').replace(/__/g, ' · ')}${line ? ` (${line.length > 60 ? `${line.slice(0, 59)}…` : line})` : ''}`
}

type Open = { tool: string; by: string | undefined; input: Args }
const open = new Map<string, Open>()
let count = 0
let waits = 0
let isWaiting = false
let lastAsk = ''
let saidAt = 0

async function say($: EngineInterface, text: string, sounds: boolean, toasts: boolean) {
  const now = await $.clock.now()
  if (now - saidAt < REPEAT_MS) return
  saidAt = now
  await alert($, 'decision', sounds, toasts, text)
}

// The call is settled (answered in the app's dialog, say): its card goes.
export async function askOver($: EngineInterface, e: { tool: string; agentId?: string }) {
  for (const [id, a] of open) {
    if (a.tool !== e.tool || a.by !== e.agentId) continue
    if (Object.entries(a.input).every(([name, v]) => JSON.stringify((e as Args)[name]) === JSON.stringify(v))) await $.ui.close({ id })
  }
}

export function registerAsk(on: On, toasts: boolean, sounds: boolean, cards: boolean, otherChats = false) {
  on('session.state', async ($, e, next) => {
    if (otherChats) void noteOwnState($, e.status).catch(() => {})
    isWaiting = e.status === 'waiting'
    waits += 1
    const mine = waits
    if (isWaiting) {
      const isPermission = e.waitingFor === 'permission prompt'
      $.clock.after(SETTLE_MS, () => {
        if (mine === waits) void say($, isPermission ? t().needsPermission(lastAsk) : t().needsAnswer, sounds, toasts).catch(() => {})
      })
    } else {
      lastAsk = ''
      for (const id of open.keys()) void $.ui.close({ id }).catch(() => {})
    }
    return next(e)
  })

  on('tool.call', { tool: ASKS_IN_APP }, async ($, e, next) => {
    void say($, t().needsApp, sounds, toasts).catch(() => {})
    return next(e)
  })

  on('classic.PermissionRequest', async ($, e, next) => {
    // The asking agent's strip turns amber until its tool runs.
    const agent = e.agent_id
    const row = agent ? (await getCrew($)).find(a => a.id === agent) : undefined
    if (row) await upsertCrew($, { id: row.id, state: 'waiting', tool: 'Needs approval' })
    const answer = await next(e)
    // Answered beneath by a settings hook or a rule: no dialog is in front of the person.
    if (answer.decision) {
      if (row) await upsertCrew($, { id: row.id, state: 'running', tool: e.tool_name })
      return answer
    }
    lastAsk = askLabel(e.tool_name, e.tool_input)
    if (!cards || !isAnswerable(e.tool_name, e.tool_input, /^[A-Za-z]:/.test($.plugin.root))) return answer
    // In the terminal the engine's prompt already is where the person looks.
    if (!(await $.session.surfaces()).includes('desktop')) return answer

    count += 1
    const id = `${PREFIX}${count}`
    const by = agent ? (row?.description ?? 'Agent') : undefined
    await setAsks($, list => [...list.filter(a => a.id !== id), { id, tool: e.tool_name, text: askText(e.tool_input), ...(by ? { by } : {}) }])
    open.set(id, { tool: e.tool_name, by: e.agent_id, input: argsOf(e.tool_input) })
    try {
      // No `focus`: a key typed for the prompt must never answer.
      const closed = await $.ui.open({ id, title: t().askTitle, wait: true })
      const value = closed.isPlaced ? closed.value : undefined
      if (value === 'allow') return { ...answer, decision: { behavior: 'allow' } }
      if (value === 'deny') return { ...answer, decision: { behavior: 'deny', message: 'The person declined this call.' } }
      // Closed without an answer: the app's dialog still asks.
      return answer
    } finally {
      open.delete(id)
      await setAsks($, list => list.filter(a => a.id !== id))
    }
  })
    // A failing card decides nothing.
    .catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: /^cockpit-ask-/ }, async ($, e, next) => {
    const ask = (await getAsks($)).find(a => a.id === e.requestId)
    if (!ask) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const id = ask.id
    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        <Text bold>{t().askWants(ask.by ?? 'Claude', ask.tool)}</Text>
        <Box mono borderStyle="round" borderColor="promptBorder" paddingX={1}>
          <Text>{ask.text}</Text>
        </Box>
        <Box flexDirection="row" gap={1}>
          <Button key="allow" variant="primary" label={t().askAllow} onPress={() => $.ui.close({ id, value: 'allow' })} />
          <Button key="deny" label={t().askDeny} onPress={() => $.ui.close({ id, value: 'deny' })} />
        </Box>
        <Text dimColor>{t().askNote}</Text>
      </Box>
    )
  })
}
