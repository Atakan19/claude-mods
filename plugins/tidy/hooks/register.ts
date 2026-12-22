import type { Register } from 'claude-code'

import { archiveMode, rules } from './rules'

// Adds the rules to the system prompt; it runs no command and deletes nothing itself.
export const register: Register = (on, options) => {
  const text = rules(options.worktrees !== false, archiveMode(options.archive))
  if (text === null) return
  on('prompt.compose', async ($, e, next) => {
    const { sections } = await next(e)
    return { sections: [...sections, { id: 'tidy:rules', text, scope: 'session' }] }
  })
}
