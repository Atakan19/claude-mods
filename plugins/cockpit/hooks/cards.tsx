import type { Elements, EngineInterface, On } from 'claude-code'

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
  if ((await $.ui.panes().catch(() => [])).some(p => p.id === PANE)) {
    // Below a long pane the card would go unseen.
    void $.ui.scroll({ in: PANE, to: 'end' }).catch(() => {})
    return true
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

export async function showCard($: EngineInterface, card: Card) {
  if (!isOn || !(await $.session.surfaces()).includes('desktop')) return
  await setCards($, list => [card, ...list.filter(c => c.id !== card.id)].slice(0, 12))
  await openForCard($)
}
export async function patchCard($: EngineInterface, id: string, patch: Partial<Card>) {
  await setCards($, list => list.map(c => (c.id === id ? { ...c, ...patch } : c)))
}
export async function dropCard($: EngineInterface, id: string) {
  if (!(await getCards($)).some(c => c.id === id)) return
  await setCards($, list => list.filter(c => c.id !== id))
  await closeAfterCard($)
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

function cardView($: EngineInterface, { Box, Text, Button, Svg, Link }: Ui, card: Card) {
  const isFailed = card.kind === 'failed'
  const buttons = buttonsOf(card)
  const press = async (value: string) => {
    if (!(await isArmed($))) return
    await dropCard($, card.id)
    if (value !== 'close') await answerCard($, card, value)
  }
  return (
    <Box key={card.id} flexDirection="column" gap="xs" paddingX={1} backgroundColor={C.card} borderStyle="round" borderColor={isFailed ? NOTICE.failedLine : C.line}>
      <Box flexDirection="row" gap={1} alignItems="flex-start">
        <Svg source={noticeSvg(card.kind)} alt="" width={16} height={20} />
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          <Text weight="medium" {...(isFailed ? { color: NOTICE.failed } : {})}>{card.url ? <Link href={card.url} label={card.title} /> : card.title}</Text>
        </Box>
        <Button key={`${card.id}/close`} plain dimColor label="✕" onPress={() => press('close')} />
      </Box>
      {card.text ? <Text dimColor>{card.text}</Text> : null}
      {card.code ? (
        <Box mono backgroundColor={C.card} paddingX={1}>
          <Text>{card.code}</Text>
        </Box>
      ) : null}
      {buttons.length > 0 || card.url ? (
        <Box flexDirection="row" flexWrap="wrap" gap={1} alignItems="center">
          {buttons.map(b => (
            <Button key={`${card.id}/${b.value}`} label={b.label} {...(b.isMain ? { variant: 'primary' as const } : {})} onPress={() => press(b.value)} />
          ))}
          {card.url ? (
            <Text size="footnote">
              <Link href={card.url} label={t().cardOpen} />
            </Text>
          ) : null}
        </Box>
      ) : null}
    </Box>
  )
}

// Registered before the pane, so the cards stand below it; with the pane switched off they stand alone.
export function registerCards(on: On, isForChats: boolean) {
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
    return (
      <Box flexDirection="column" gap={1}>
        {pane}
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
