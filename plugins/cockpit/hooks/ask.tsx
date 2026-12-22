import type { EngineInterface, On } from 'claude-code'

import type { Ask, Question } from '../types'
import { explainCall } from './brief'
import type { Ui } from './cards'
import { cardFrame, closeAfterCard, isArmed, MAX_CODE, openForCard } from './cards'
import { ANSWER_EVERY, noteOwnState, offerAsk, takeAnswer } from './chats'
import { alert } from './data'
import { closeDeck, deckQuestions, deckState, explainDeck, isDeckOn, offerDeck, readDeckAnswers } from './deck'
import { t } from './i18n'
import { getAsks, getCrew, setAsks, upsertCrew } from './state'

// Claude waits for the person: a permission prompt or a question gets a card at the foot of the cockpit pane that answers it,
// and another chat of this computer may answer it from a card of its own; where no card shows, a toast says
// for what. The app's own dialog stays up; whichever is answered first counts.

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

// A question's choices, where a press on one answers it: one choice each, no form fields.
export function readQuestions(input: unknown): Question[] | null {
  const list = argsOf(input).questions
  if (!Array.isArray(list) || list.length === 0) return null
  const read = list.map(argsOf).map(q => {
    const options = Array.isArray(q.options) ? q.options.map(argsOf).filter(o => typeof o.label === 'string') : []
    if (typeof q.question !== 'string' || q.multiSelect === true || options.length < 2 || (q.kind !== undefined && q.kind !== 'choice')) return null
    return { question: plain(q.question), options: options.map(o => ({ label: plain(String(o.label)), ...(typeof o.description === 'string' && o.description ? { description: plain(o.description) } : {}) })) }
  })
  return read.every(q => q !== null) ? (read as Question[]) : null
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

// `settle` ends the wait: with what was pressed, or nothing when the app's dialog was answered.
type Open = { tool: string; by: string | undefined; input: Args; isPlaced: boolean; settle: (value?: string) => void }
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
  alert($, 'decision', sounds, toasts, text)
}

async function settle($: EngineInterface, id: string, value?: string) {
  open.get(id)?.settle(value)
  await setAsks($, list => list.filter(a => a.id !== id))
}

// Asks the store for what the person pressed in another chat, until the ask is over.
function listen($: EngineInterface, id: string, askId: string, isOffered: (value: string) => boolean) {
  $.clock.after(ANSWER_EVERY, () => {
    if (!open.has(id)) return
    void takeAnswer($, askId)
      .then(async value => {
        if (value !== null && isOffered(value)) await settle($, id, value)
        else listen($, id, askId, isOffered)
      })
      .catch(() => listen($, id, askId, isOffered))
  })
}

// The call is settled (answered in the app's dialog, say): its card goes.
export async function askOver($: EngineInterface, e: { tool: string; agentId?: string }) {
  for (const [id, a] of open) {
    if (a.tool !== e.tool || a.by !== e.agentId) continue
    if (Object.entries(a.input).every(([name, v]) => JSON.stringify((e as Args)[name]) === JSON.stringify(v))) await settle($, id)
  }
}

export function registerAsk(on: On, toasts: boolean, sounds: boolean, cards: boolean, otherChats = false) {
  on('session.state', async ($, e, next) => {
    if (otherChats) void noteOwnState($, e.status).catch(() => {})
    deckState($, e.status)
    isWaiting = e.status === 'waiting'
    waits += 1
    const mine = waits
    if (isWaiting) {
      const isPermission = e.waitingFor === 'permission prompt'
      $.clock.after(SETTLE_MS, () => {
        if (mine === waits && ![...open.values()].some(a => a.isPlaced)) void say($, isPermission ? t().needsPermission(lastAsk) : t().needsAnswer, sounds, toasts).catch(() => {})
      })
    } else {
      lastAsk = ''
      for (const id of open.keys()) void settle($, id).catch(() => {})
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
    const questions = e.tool_name === 'AskUserQuestion' ? readQuestions(e.tool_input) : null
    const isCall = isAnswerable(e.tool_name, e.tool_input, /^[A-Za-z]:/.test($.plugin.root))
    // A device takes several choices to one question too, which a card does not.
    const onDeck = isDeckOn() ? (e.tool_name === 'AskUserQuestion' ? deckQuestions(e.tool_input) : isCall) : null
    const onCards = cards && (questions !== null || isCall)
    if (!onCards && !onDeck) return answer
    // In the terminal the engine's prompt already is where the person looks.
    const isDesktop = onCards && (await $.session.surfaces()).includes('desktop')
    const isShared = onCards && otherChats
    if (!isDesktop && !isShared && !onDeck) return answer

    count += 1
    const id = `${PREFIX}${count}`
    const askId = `${(await $.clock.now()).toString(36)}-${await $.session.id().catch(() => 'x')}-${count}`
    const by = agent ? (row?.description ?? 'Agent') : undefined
    const deckAsks = Array.isArray(onDeck) ? onDeck : null
    const text = questions || deckAsks ? (questions ?? deckAsks!).map(q => q.question).join('\n') : askText(e.tool_input)
    const always = e.permission_suggestions ?? []
    const pressed = new Promise<string | undefined>(resolve => {
      open.set(id, { tool: e.tool_name, by: e.agent_id, input: argsOf(e.tool_input), isPlaced: false, settle: resolve })
    })
    try {
      if (isDesktop) {
        await setAsks($, list => [...list.filter(a => a.id !== id), { id, tool: e.tool_name, text, ...(by ? { by } : {}), ...(questions ? { questions } : {}) }])
        const isPlaced = await openForCard($)
        const mine = open.get(id)
        if (mine) mine.isPlaced = isPlaced
        if (isPlaced && isWaiting) saidAt = await $.clock.now()
        if (!isPlaced && !isShared && !onDeck) return answer
      }
      // Another chat's card takes one question; more of them, or a long call, it only names.
      const only = questions?.length === 1 ? questions[0]! : undefined
      const share = async (explain?: string) => {
        if (!isShared || !open.has(id)) return
        const more = questions ? (only ? { options: only.options.map(o => o.label) } : {}) : explain ? { explain } : {}
        await offerAsk($, { id: askId, kind: questions ? 'question' : 'permission', tool: e.tool_name, text, ...more })
      }
      // Sharing may fail (no store, say); the card here works without it.
      await share().catch(() => {})
      if (onDeck) {
        const offer = { id: askId, tool: e.tool_name, text, ...(by ? { by } : {}) }
        const take = (value: string) => settle($, id, value)
        if (deckAsks) await offerDeck($, { ...offer, kind: 'question', questions: deckAsks }, v => readDeckAnswers(v, deckAsks) !== null, v => take(`deck:${v}`))
        else await offerDeck($, { ...offer, kind: 'permission', ...(always.length > 0 ? { canAlways: true } : {}) }, v => v === 'allow' || v === 'deny' || (v === 'always' && always.length > 0), take)
      }
      if (isShared && only) listen($, id, askId, v => /^o\d$/.test(v) && Number(v.slice(1)) < only.options.length)
      else if (isShared && !questions && text.length <= MAX_CODE) listen($, id, askId, v => v === 'allow' || v === 'deny')
      if (!questions && !deckAsks) {
        void explainCall($, e.tool_name, text)
          .then(async explain => {
            if (explain === '' || !open.has(id)) return
            await setAsks($, list => list.map(a => (a.id === id ? { ...a, explain } : a)))
            await share(explain)
            await explainDeck($, askId, explain)
          })
          .catch(() => {})
      }
      const value = await pressed
      if (value === undefined) return answer
      if (deckAsks && value.startsWith('deck:')) {
        const given = readDeckAnswers(value.slice(5), deckAsks)!
        return { ...answer, decision: { behavior: 'allow', updatedInput: { ...argsOf(e.tool_input), answers: Object.fromEntries(deckAsks.map((q, i) => [q.question, given[i]!])) } } }
      }
      if (questions) {
        const given = only && /^o\d$/.test(value) ? [only.options[Number(value.slice(1))]!.label] : (JSON.parse(value) as string[])
        const raw = argsOf(e.tool_input).questions as { question: string }[]
        return { ...answer, decision: { behavior: 'allow', updatedInput: { ...argsOf(e.tool_input), answers: Object.fromEntries(raw.map((q, i) => [q.question, given[i]!])) } } }
      }
      if (value === 'allow') return { ...answer, decision: { behavior: 'allow' } }
      if (value === 'always') return { ...answer, decision: { behavior: 'allow', updatedPermissions: always } }
      if (value === 'deny') return { ...answer, decision: { behavior: 'deny', message: 'The person declined this call.' } }
      return answer
    } finally {
      open.delete(id)
      await closeDeck($, askId).catch(() => {})
      await setAsks($, list => list.filter(a => a.id !== id))
      await closeAfterCard($)
    }
  })
    // A failing card decides nothing.
    .catch(($, e, next) => next(e))
}

// The pane was closed by hand: the app's dialogs still ask.
export function dropAsks() {
  for (const a of open.values()) a.settle()
}

export function askView($: EngineInterface, ui: Ui, ask: Ask) {
  const { Box, Text, Button } = ui
  const id = ask.id
  const given = ask.answers ?? []
  const q = ask.questions?.[given.length]
  // Choices with a line on each need the room.
  const isLong = q?.options.some(o => o.description) ?? false
  const press = async (value?: string) => {
    if (await isArmed($)) await settle($, id, value)
  }
  const pick = async (label: string) => {
    if (!(await isArmed($))) return
    const answers = [...given, label]
    if (answers.length === ask.questions!.length) await settle($, id, JSON.stringify(answers))
    else await setAsks($, list => list.map(a => (a.id === id ? { ...a, answers } : a)))
  }
  const title = !q ? t().askWants(ask.by ?? 'Claude', ask.tool) : ask.questions!.length > 1 ? t().askStep(given.length + 1, ask.questions!.length) : t().needsAnswer
  const children = q ? (
    <Box flexDirection="column" gap="xs">
      <Box flexDirection={isLong ? 'column' : 'row'} flexWrap={isLong ? 'nowrap' : 'wrap'} gap={isLong ? 'xs' : 1}>
        {q.options.map((o, i) => (
          <Box key={`o${given.length}-${i}`} flexDirection="row" gap={1} alignItems="center">
            <Button key={`${id}/${given.length}-${i}`} label={o.label} onPress={() => pick(o.label)} />
            {o.description ? (
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text dimColor size="footnote">{o.description}</Text>
              </Box>
            ) : null}
          </Box>
        ))}
      </Box>
      <Text dimColor size="footnote">{t().askOwnWords}</Text>
    </Box>
  ) : (
    <Box flexDirection="row" gap={1}>
      <Button key={`${id}/deny`} label={t().askDeny} onPress={() => press('deny')} />
      <Button key={`${id}/allow`} variant="primary" label={t().askAllow} onPress={() => press('allow')} />
    </Box>
  )
  const text = q ? q.question : ask.explain
  return cardFrame(ui, { id, kind: q ? 'question' : 'waiting', title, isWide: isLong, ...(text ? { text } : {}), ...(q ? {} : { code: ask.text }), onClose: () => press(), children })
}
