import { expect, test } from 'claude-code/testing'

import { archiveMode, rules } from '../hooks/rules'

const core = { id: 'intro', text: 'core', scope: 'shared' as const }
const request = { model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] }

test('each rule can be switched off, and an unknown archive mode asks', () => {
  expect(rules(false, 'off')).toBe(null)
  expect(rules(true, 'off')).not.toContain('## Chats')
  expect(rules(false, 'ask')).not.toContain('## Worktrees')
  expect(rules(true, 'ask')).toContain('offering once to archive')
  expect(rules(true, 'auto')).toContain('without asking')
  expect(archiveMode('nonsense')).toBe('ask')
  expect(archiveMode(undefined)).toBe('ask')
})

test('the rules come last in the system prompt and the engine\'s sections stay', async ($, on) => {
  on('prompt.compose', () => ({ sections: [core] }))
  const { sections } = await $.prompt.compose(request)
  expect(sections.map(s => s.id)).toEqual(['intro', 'tidy:rules'])
  expect(sections[1]?.scope).toBe('session')
  expect(sections[1]?.text).toBe(rules(true, 'ask'))
})

test('with both rules off the prompt is untouched', { options: { worktrees: false, archive: 'off' } }, async ($, on) => {
  on('prompt.compose', () => ({ sections: [core] }))
  expect((await $.prompt.compose(request)).sections).toEqual([core])
})
