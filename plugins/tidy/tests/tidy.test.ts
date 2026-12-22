import { expect, test } from 'claude-code/testing'

import { archiveMode, rules } from '../hooks/rules'

const core = { id: 'intro', text: 'core', scope: 'shared' as const }
const request = { model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] }

const all = { worktrees: true, archive: 'ask' as const, pullRequests: true, computer: true }
const none = { worktrees: false, archive: 'off' as const, pullRequests: false, computer: false }

test('each rule can be switched off on its own, and an unknown archive mode asks', () => {
  const headings = (text: string | null) => (text ?? '').split('\n').filter(line => line.startsWith('## '))
  expect(rules(none)).toBe(null)
  expect(headings(rules(all))).toEqual(['## Worktrees', '## Chats', '## Pull requests', "## The person's computer"])
  expect(headings(rules({ ...none, worktrees: true }))).toEqual(['## Worktrees'])
  expect(headings(rules({ ...none, pullRequests: true }))).toEqual(['## Pull requests'])
  expect(headings(rules({ ...none, computer: true }))).toEqual(["## The person's computer"])
  expect(rules({ ...none, archive: 'ask' })).toContain('offering once to archive')
  expect(rules({ ...none, archive: 'auto' })).toContain('archive it without asking')
  expect(archiveMode('nonsense')).toBe('ask')
  expect(archiveMode(undefined)).toBe('ask')
})

test('the rules come last in the system prompt and the engine\'s sections stay', async ($, on) => {
  on('prompt.compose', () => ({ sections: [core] }))
  const { sections } = await $.prompt.compose(request)
  expect(sections.map(s => s.id)).toEqual(['intro', 'tidy:rules'])
  expect(sections[1]?.scope).toBe('session')
  expect(sections[1]?.text).toBe(rules(all))
})

test('with every rule off the prompt is untouched', { options: none }, async ($, on) => {
  on('prompt.compose', () => ({ sections: [core] }))
  expect((await $.prompt.compose(request)).sections).toEqual([core])
})
