import type { EngineInterface, On } from 'claude-code'

import type { Card } from '../types'
import { oneLine } from './brief'
import { answerCard } from './chats'
import { t } from './i18n'
import { C, noticeSvg, NOTICE } from './look'
import { getCards, setCards } from './state'

// What the person can act on, as rows over the message box: another chat's permission or question, a failed
// turn. The app draws its own type and buttons there; what floats over the chat it would set in monospace.
// The toast announces, the row stays until it is answered, closed or over.

const MAX_SHOWN = 2
// A command longer than this is answered in its own chat, where it can be read.
export const MAX_CODE = 420
// A row may appear right under a click meant for something else: a press counts only once the rows stood still.
const ARM_MS = 600

export async function showCard($: EngineInterface, card: Card) {
  await setCards($, list => [card, ...list.filter(c => c.id !== card.id)].slice(0, 12))
}
export async function patchCard($: EngineInterface, id: string, patch: Partial<Card>) {
  await setCards($, list => list.map(c => (c.id === id ? { ...c, ...patch } : c)))
}
export async function dropCard($: EngineInterface, id: string) {
  await setCards($, list => (list.some(c => c.id === id) ? list.filter(c => c.id !== id) : list))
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
  return (card.options ?? []).map((o, i) => ({ value: `o${i}`, label: oneLine(o, 60) }))
}

let shown = ''
let since = 0

export function registerCards(on: On) {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if (e.surface !== 'desktop' || e.props.hasSurvey) return below
    const cards = await getCards($)
    const top = cards.slice(0, MAX_SHOWN)
    const ids = top.map(c => c.id).join()
    if (ids !== shown) {
      shown = ids
      since = await $.clock.now()
    }
    if (top.length === 0) return below
    const { Box, Text, Button, Svg } = $.ui.resolve(e)
    const press = async (card: Card, value: string) => {
      if ((await $.clock.now()) - since < ARM_MS) return
      await dropCard($, card.id)
      if (value !== 'close') await answerCard($, card, value)
    }
    return (
      <Box flexDirection="column" gap={1}>
        {top.map(card => {
          const isFailed = card.kind === 'failed'
          const buttons = buttonsOf(card).map(b => (
            <Button key={`${card.id}/${b.value}`} label={b.label} {...(b.isMain ? { variant: 'primary' as const } : {})} onPress={() => press(card, b.value)} />
          ))
          // Choices may be long, so they get a line of their own; Allow, Deny and Continue stand at the right.
          const isList = card.kind === 'question'
          return (
            <Box key={card.id} flexDirection="row" gap={1} alignItems="flex-start" paddingX={1} backgroundColor={C.card} borderStyle="round" borderColor={isFailed ? NOTICE.failedLine : C.line}>
              <Svg source={noticeSvg(card.kind)} alt="" width={16} height={20} />
              <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap="xs">
                <Text weight="medium" {...(isFailed ? { color: NOTICE.failed } : {})}>{card.title}</Text>
                {card.text ? <Text dimColor>{card.text}</Text> : null}
                {card.code ? <Text mono size="footnote">{card.code}</Text> : null}
                {isList && buttons.length > 0 ? <Box flexDirection="row" flexWrap="wrap" gap={1}>{buttons}</Box> : null}
              </Box>
              {!isList && buttons.length > 0 ? <Box flexDirection="row" flexShrink={0} gap={1} alignSelf="center">{buttons}</Box> : null}
              <Button key={`${card.id}/close`} plain dimColor label="✕" onPress={() => press(card, 'close')} />
            </Box>
          )
        })}
        {cards.length > MAX_SHOWN ? <Text dimColor size="footnote">{t().more(cards.length - MAX_SHOWN)}</Text> : null}
        {below}
      </Box>
    )
  })
}
