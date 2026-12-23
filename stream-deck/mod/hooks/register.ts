import type { Register } from 'claude-code'

import { registerAsks } from './ask'
import { registerDeck } from './deck'

export const register: Register = (on, options) => {
  const k = options.handoffAtK ?? 200
  registerDeck(on, typeof k === 'number' && k > 0 ? Math.round(k * 1000) : 0)
  registerAsks(on)
}
