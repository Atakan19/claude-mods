import type { EngineInterface, On } from 'claude-code'

import type { Card } from '../types'
import { oneLine } from './brief'
import { answerCard } from './chats'
import { t } from './i18n'
import { C, noticeSvg, NOTICE } from './look'
import { getCards, setCards } from './state'

// What the person can act on: another chat's permission or question, a failed turn. The app's toast is
// text alone, so the cards stand at the top right beside the chat, in a tab with the app's own type and buttons. The tab opens with the first card and closes with the last.

const NOTICES = 'cockpit-notices'
// A command longer than this is answered in its own chat, where it can be read.
export const MAX_CODE = 420
// A card may appear right under a click meant for something else: a press counts only once the cards stood still.
const ARM_MS = 600

let isOn = false

// Whether the person sees it now; where not, a toast has to say it.
export async function showCard($: EngineInterface, card: Card): Promise<boolean> {
  if (!isOn || !(await $.session.surfaces()).includes('desktop')) return false
  await setCards($, list => [card, ...list.filter(c => c.id !== card.id)].slice(0, 12))
  // No `focus`: a key typed for the prompt must never answer.
  return (await $.ui.open({ id: NOTICES, title: t().noticesTitle })).isPlaced
}
export async function patchCard($: EngineInterface, id: string, patch: Partial<Card>) {
  await setCards($, list => list.map(c => (c.id === id ? { ...c, ...patch } : c)))
}
export async function dropCard($: EngineInterface, id: string) {
  const cards = await getCards($)
  if (!cards.some(c => c.id === id)) return
  await setCards($, list => list.filter(c => c.id !== id))
  if (cards.length === 1) await $.ui.close({ id: NOTICES })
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
  isOn = true
  on('ui.render', { component: 'Pane', requestId: NOTICES }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const cards = await getCards($)
    const ids = cards.map(c => c.id).join()
    if (ids !== shown) {
      shown = ids
      since = await $.clock.now()
    }
    const { Box, Text, Button, Svg } = $.ui.resolve(e)
    const press = async (card: Card, value: string) => {
      if ((await $.clock.now()) - since < ARM_MS) return
      await dropCard($, card.id)
      if (value !== 'close') await answerCard($, card, value)
    }
    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        {cards.map(card => {
          const isFailed = card.kind === 'failed'
          const buttons = buttonsOf(card)
          return (
            <Box key={card.id} flexDirection="column" gap="xs" paddingX={1} backgroundColor={C.card} borderStyle="round" borderColor={isFailed ? NOTICE.failedLine : C.line}>
              <Box flexDirection="row" gap={1} alignItems="flex-start">
                <Svg source={noticeSvg(card.kind)} alt="" width={16} height={20} />
                <Box flexGrow={1} flexShrink={1} minWidth={0}>
                  <Text weight="medium" {...(isFailed ? { color: NOTICE.failed } : {})}>{card.title}</Text>
                </Box>
                <Button key={`${card.id}/close`} plain dimColor label="✕" onPress={() => press(card, 'close')} />
              </Box>
              {card.text ? <Text dimColor>{card.text}</Text> : null}
              {card.code ? (
                <Box mono backgroundColor={C.card} paddingX={1}>
                  <Text>{card.code}</Text>
                </Box>
              ) : null}
              {buttons.length > 0 ? (
                <Box flexDirection="row" flexWrap="wrap" gap={1}>
                  {buttons.map(b => (
                    <Button key={`${card.id}/${b.value}`} label={b.label} {...(b.isMain ? { variant: 'primary' as const } : {})} onPress={() => press(card, b.value)} />
                  ))}
                </Box>
              ) : null}
            </Box>
          )
        })}
      </Box>
    )
  })

  // Closed by hand: the cards have been seen, the chats still ask by themselves.
  on('ui.close', { id: NOTICES }, async ($, e, next) => {
    const r = await next(e)
    if (e.origin.kind !== 'plugin') await setCards($, () => [])
    return r
  }).catch(($, e, next) => next(e))
}
