import type { EngineInterface, On } from 'claude-code'

import type { Card } from '../types'
import { oneLine } from './brief'
import { answerCard } from './chats'
import { t } from './i18n'
import { C } from './look'
import { getCards, setCards } from './state'

// Cards over the chat's top right corner, in place of the app's plain toasts: each kind looks its own way
// and may carry buttons. They float from the cell beside the prompt, which the app takes away while this
// chat asks the person something; then, and on every other surface, the toast says it.

const WIDTH = 46
const MIN = { columns: 34, rows: 10 }
const MAX_SHOWN = 3
// A command longer than this is answered in its own chat, where it can be read.
export const MAX_CODE = 420
const SHOW_MS = { done: 10_000, failed: 60_000 }

const LOOK: Record<Card['kind'], { mark: string; color: string; tint: string; border: string }> = {
  done: { mark: '✓', color: C.ok, tint: 'rgba(63,166,107,0.08)', border: 'rgba(63,166,107,0.45)' },
  failed: { mark: '✕', color: C.alert, tint: 'rgba(214,69,69,0.22)', border: C.alert },
  waiting: { mark: '!', color: C.warn, tint: 'rgba(217,150,43,0.12)', border: C.warn },
  question: { mark: '?', color: C.chat, tint: 'rgba(139,111,224,0.14)', border: C.chat },
}

// Whether the app drew the cell with room for a card when it last asked.
let hasRoom = false
export const canFloat = () => hasRoom
export const setFloat = (on: boolean) => {
  hasRoom = on
}

export async function showCard($: EngineInterface, card: Card) {
  await setCards($, list => [card, ...list.filter(c => c.id !== card.id)].slice(0, 12))
  const ms = card.kind === 'done' || card.kind === 'failed' ? SHOW_MS[card.kind] : null
  if (ms !== null) $.clock.after(ms, () => void setCards($, list => list.filter(c => c.id !== card.id || c.at !== card.at)).catch(() => {}))
}
export async function patchCard($: EngineInterface, id: string, patch: Partial<Card>) {
  await setCards($, list => list.map(c => (c.id === id ? { ...c, ...patch } : c)))
}
export async function dropCard($: EngineInterface, id: string) {
  await setCards($, list => (list.some(c => c.id === id) ? list.filter(c => c.id !== id) : list))
}

// The buttons under a card: its value goes to `onPress` as it is.
export function buttonsOf(card: Card): { value: string; label: string; color: string }[] {
  if (card.kind === 'failed' && card.canRetry) return [{ value: 'retry', label: t().cardRetry, color: C.alert }]
  if (card.kind === 'waiting' && card.askId) {
    return [
      { value: 'allow', label: t().askAllow, color: C.ok },
      { value: 'deny', label: t().askDeny, color: C.alert },
    ]
  }
  if (card.kind === 'question' && card.askId) return (card.options ?? []).map((o, i) => ({ value: `o${i}`, label: oneLine(o, WIDTH - 8), color: C.chat }))
  return []
}

export function registerCards(on: On) {
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    hasRoom = e.props.floatColumns >= MIN.columns && e.props.floatRows >= MIN.rows
    const cards = await getCards($)
    if (!hasRoom || cards.length === 0) return next(e)
    const { Box, Text, Client } = $.ui.resolve(e)
    const width = Math.min(WIDTH, e.props.floatColumns - 2)
    const button = (key: string, label: string, color: string, fill: string) => <Client key={key} module="./press.tsx" props={{ label: ` ${label} `, color, fill }} width={label.length + 2} height={1} />
    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" bottom={0} right={-Math.max(0, e.props.maxColumns - 1)} width={width} height={e.props.floatRows - 1} flexDirection="column" gap={1}>
          {cards.slice(0, MAX_SHOWN).map(card => {
            const look = LOOK[card.kind]
            const buttons = buttonsOf(card)
            return (
              <Box key={card.id} flexDirection="column" flexShrink={0} width={width} borderStyle="round" borderColor={look.border} backgroundColor="background">
                <Box flexDirection="column" paddingX={1} paddingY={card.kind === 'done' ? 0 : 1} gap={buttons.length > 0 ? 1 : 0} backgroundColor={look.tint}>
                  <Box flexDirection="row" gap={1}>
                    <Box backgroundColor={look.color} flexShrink={0} height={1}>
                      <Text bold color="#ffffff">{` ${look.mark} `}</Text>
                    </Box>
                    <Box flexGrow={1} flexShrink={1}>
                      <Text bold>{card.title}</Text>
                    </Box>
                    {button(`${card.id}/close`, '✕', C.twig, 'transparent')}
                  </Box>
                  {card.text ? <Text {...(card.kind === 'failed' ? { color: look.color } : {})}>{card.text}</Text> : null}
                  {card.code ? (
                    <Box backgroundColor={C.card} paddingX={1}>
                      <Text>{card.code}</Text>
                    </Box>
                  ) : null}
                  {buttons.length > 0 ? (
                    <Box flexDirection={card.kind === 'question' ? 'column' : 'row'} gap={1}>
                      {buttons.map(b => button(`${card.id}/${b.value}`, b.label, b.color, C.track))}
                    </Box>
                  ) : null}
                </Box>
              </Box>
            )
          })}
          {cards.length > MAX_SHOWN ? <Text dimColor>{t().more(cards.length - MAX_SHOWN)}</Text> : null}
        </Box>
      </Box>
    )
  })

  on('ui.message', { component: 'BesidePrompt' }, async ($, e, next) => {
    const card = (await getCards($)).find(c => e.element.startsWith(`${c.id}/`))
    if (!card) return next(e)
    const value = e.element.slice(card.id.length + 1)
    await dropCard($, card.id)
    // Only what the card offers counts.
    if (value !== 'close' && buttonsOf(card).some(b => b.value === value)) await answerCard($, card, value)
    return next(e)
  })
}
