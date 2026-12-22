import type { Elements, EngineInterface, On, RenderChildren } from 'claude-code'

import type { Card } from '../types'
import { askView, dropAsks } from './ask'
import { oneLine } from './brief'
import { answerCard } from './chats'
import { t } from './i18n'
import { C, noticeSvg, NOTICE } from './look'
import { getAsks, getCards, PANE, setCards } from './state'

// What the person can act on, at the foot of the cockpit pane: this chat's own permission or question, another
// chat's, a failed turn. The app's toast is text alone; here it draws its own type and buttons.

// A command longer than this is answered in its own chat, where it can be read.
export const MAX_CODE = 420
// A new card moves the others right under a click meant for them: a press counts only once they stood still.
const ARM_MS = 600

export type Ui = Pick<Elements['desktop'], 'Box' | 'Text' | 'Svg' | 'Button' | 'Link'>

let isOn = false
// The pane was closed and opened for a card only; it closes again with the last one.
let isOurs = false

// Brings the pane up for a card; whether the surface has a place for it.
export async function openForCard($: EngineInterface): Promise<boolean> {
  const pane = (await $.ui.panes().catch(() => [])).find(p => p.id === PANE)
  if (pane) {
    // Below a long pane the card would go unseen.
    void $.ui.scroll({ in: PANE, to: 'end' }).catch(() => {})
    return pane.isPlaced
  }
  isOurs = true
  // No `focus`: a key typed for the prompt must never answer.
  return (await $.ui.open({ id: PANE, title: 'Cockpit' })).isPlaced
}
async function hasCards($: EngineInterface) {
  return (await getCards($)).length > 0 || (await getAsks($)).length > 0
}
export async function closeAfterCard($: EngineInterface) {
  if (!isOurs || (await hasCards($))) return
  isOurs = false
  await $.ui.close({ id: PANE })
  // One that came while the pane closed brings it back.
  if (await hasCards($)) await openForCard($)
}

// Whether the card is in view: then no toast says the same.
export async function showCard($: EngineInterface, card: Card): Promise<boolean> {
  if (!isOn || !(await $.session.surfaces()).includes('desktop')) return false
  await setCards($, list => [card, ...list.filter(c => c.id !== card.id)].slice(0, 12))
  return openForCard($)
}
export async function patchCard($: EngineInterface, id: string, patch: Partial<Card>) {
  await setCards($, list => list.map(c => (c.id === id ? { ...c, ...patch } : c)))
}
export async function dropCard($: EngineInterface, id: string) {
  if (!(await getCards($)).some(c => c.id === id)) return
  await setCards($, list => list.filter(c => c.id !== id))
  await closeAfterCard($)
}

// The person left this chat, most likely by a click on a card: the app tells of no click on a link, only that
// its page went. Those that lead into a chat go; answers which chats they were of.
export async function leaveCards($: EngineInterface): Promise<string[]> {
  const gone = (await getCards($)).filter(c => c.url).map(c => c.id)
  if (gone.length === 0) return gone
  await setCards($, list => list.filter(c => !gone.includes(c.id)))
  await closeAfterCard($)
  return gone
}

// The buttons of a card: its value goes to `answerCard` as it is.
export function buttonsOf(card: Card): { value: string; label: string; isMain?: true }[] {
  if (card.kind === 'failed') return card.canRetry ? [{ value: 'retry', label: t().cardRetry }] : []
  if (!card.askId) return []
  if (card.kind === 'waiting') {
    return [
      { value: 'deny', label: t().askDeny },
      { value: 'allow', label: t().askAllow, isMain: true },
    ]
  }
  return (card.options ?? []).map((o, i) => ({ value: `o${i}`, label: oneLine(o, 120) }))
}

let shown = ''
let since = 0
export async function isArmed($: EngineInterface) {
  return (await $.clock.now()) - since >= ARM_MS
}

// A small card at the right edge: the sign, whose it is, what it wants, ✕. One with much to read takes the
// whole width.
const CARD_W = 32
const MAX_SMALL = 160
type Frame = { id: string; kind: Card['kind']; title: string; text?: string; code?: string; url?: string; isWide?: boolean; onClose: () => unknown; children?: RenderChildren }
export function cardFrame({ Box, Text, Button, Svg, Link }: Ui, { id, kind, title, text, code, url, isWide, onClose, children }: Frame) {
  const isFailed = kind === 'failed'
  const isSmall = !isWide && (code?.length ?? 0) <= MAX_SMALL && (text?.length ?? 0) <= MAX_SMALL * 2
  // The words are the way into the chat: only a link opens one, and it holds text alone.
  const line = (words: string) => (url ? <Link href={url} label={words} /> : words)
  return (
    <Box key={id} flexDirection="column" alignSelf={isSmall ? 'flex-end' : 'auto'} {...(isSmall ? { width: CARD_W } : {})} gap="xs" paddingX={1} backgroundColor={C.card} borderStyle="round" borderColor={isFailed ? NOTICE.failedLine : C.line}>
      <Box flexDirection="row" gap={1} alignItems="flex-start">
        <Svg source={noticeSvg(kind)} alt="" width={16} height={20} />
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text weight="medium" {...(isFailed ? { color: NOTICE.failed } : {})}>{line(title)}</Text>
          {text ? <Text dimColor>{line(text)}</Text> : null}
        </Box>
        <Button key={`${id}/close`} plain dimColor label="✕" onPress={() => onClose()} />
      </Box>
      {code ? (
        <Box mono backgroundColor={C.card} paddingX={1}>
          <Text>{code}</Text>
        </Box>
      ) : null}
      {children}
    </Box>
  )
}

function cardView($: EngineInterface, ui: Ui, card: Card) {
  const { Box, Button } = ui
  const buttons = buttonsOf(card)
  const press = async (value: string) => {
    if (!(await isArmed($))) return
    await dropCard($, card.id)
    if (value !== 'close') await answerCard($, card, value)
  }
  const children =
    buttons.length > 0 ? (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        {buttons.map(b => (
          <Button key={`${card.id}/${b.value}`} label={b.label} {...(b.isMain ? { variant: 'primary' as const } : {})} onPress={() => press(b.value)} />
        ))}
      </Box>
    ) : null
  return cardFrame(ui, { ...card, onClose: () => press('close'), children })
}

// Registered before the pane, so the cards stand below it; with the pane switched off they stand alone.
export function registerCards(on: On, isForChats: boolean, hasPane: boolean) {
  isOn = isForChats
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const asks = await getAsks($)
    const cards = await getCards($)
    // A question's next step is a new sight too.
    const ids = [...asks.map(a => `${a.id}:${a.answers?.length ?? 0}`), ...cards.map(c => c.id)].join()
    if (ids !== shown) {
      shown = ids
      since = await $.clock.now()
    }
    const pane = await next(e)
    if (ids === '') return pane
    const ui = $.ui.resolve(e)
    const { Box } = ui
    // As tall as the pane, so the cards stand at its lower edge and move down when one goes. In rows: a share
    // counts only where what is around has a height of its own. One less, or the pane would scroll for nothing.
    const rows = e.props.scroll.bodyRows
    return (
      <Box flexDirection="column" gap={1} {...(hasPane ? { minHeight: rows > 1 ? rows - 1 : '100%' } : {})}>
        {pane}
        {hasPane ? <Box flexGrow={1} /> : null}
        {cards.map(card => cardView($, ui, card))}
        {asks.map(ask => askView($, ui, ask))}
      </Box>
    )
  })

  // Closed by hand: the cards have been seen, and the app's own dialogs still ask.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    const r = await next(e)
    if (e.origin.kind !== 'plugin') {
      isOurs = false
      dropAsks()
      await setCards($, () => [])
    }
    return r
  }).catch(($, e, next) => next(e))

  // Asked for by hand, it stays.
  on('command.run', { command: 'cockpit' }, async ($, e, next) => {
    isOurs = false
    return next(e)
  })
}
