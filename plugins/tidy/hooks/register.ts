import type { Register } from 'claude-code'

import { archiveMode, mergeMode, rules } from './rules'

// Adds the rules to the system prompt; it runs no command and deletes nothing itself.
export const register: Register = (on, options) => {
  const text = rules({
    independent: options.independent !== false,
    worktrees: options.worktrees !== false,
    archive: archiveMode(options.archive),
    pullRequests: options.pullRequests !== false,
    merge: mergeMode(options.merge),
    computer: options.computer !== false,
  })
  if (text === null) return
  on('prompt.compose', async ($, e, next) => {
    const { sections } = await next(e)
    return { sections: [...sections, { id: 'tidy:rules', text, scope: 'session' }] }
  })
}
