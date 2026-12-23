import type { Register } from 'claude-code'

import { registerBand } from './band'
import { registerChats } from './chats'
import { registerData } from './data'
import { registerDeck } from './deck'
import { handoffTokens, registerHandoff } from './handoff'
import { registerPane } from './pane'
import { registerPlan, registerPlanTool } from './plan'
import { registerReply } from './reply'
import { registerSpinner } from './spinner'
import { registerSuggest } from './suggest'

// Wiring only: each part lives in its own file and can be switched off in /config.
export const register: Register = (on, options) => {
  const handoffAt = handoffTokens(options.handoffAtK ?? 200)
  const otherChats = options.otherChats !== false
  if (otherChats) registerChats(on)
  registerData(on, options.pane !== false, options.sounds !== false, options.language, options.planTool === true, handoffAt, otherChats, options.deck !== false)
  if (options.deck !== false) registerDeck(on)
  registerSuggest(on, options.suggest !== false)
  // A hint only: past the size the band recommends /handoff, and the person decides when.
  if (handoffAt > 0) registerHandoff(on)
  if (options.plan !== false) registerPlan(on)
  // Off by default: the tool's description costs tokens on every request.
  if (options.planTool === true) registerPlanTool(on)
  if (options.band !== false) registerBand(on, options)
  if (options.pane !== false) registerPane(on, options)
  if (options.replyLine !== false) registerReply(on)
  if (options.spinner !== false) registerSpinner(on)
}
