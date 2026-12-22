import { expect, test } from 'claude-code/testing'

import { archiveMode, mergeMode, rules } from '../hooks/rules'

const core = { id: 'intro', text: 'core', scope: 'shared' as const }
const request = { model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] }

const all = { independent: true, worktrees: true, archive: 'ask' as const, pullRequests: true, merge: 'green' as const, computer: true }
const none = { independent: false, worktrees: false, archive: 'off' as const, pullRequests: false, merge: 'green' as const, computer: false }

test('each rule can be switched off on its own, and an unknown archive mode asks', () => {
  const headings = (text: string | null) => (text ?? '').split('\n').filter(line => line.startsWith('## '))
  expect(rules(none)).toBe(null)
  expect(headings(rules(all))).toEqual(['## Working on your own', '## Worktrees', '## Chats', '## Pull requests', "## The person's computer"])
  expect(headings(rules({ ...none, independent: true }))).toEqual(['## Working on your own'])
  expect(headings(rules({ ...none, worktrees: true }))).toEqual(['## Worktrees'])
  expect(headings(rules({ ...none, pullRequests: true }))).toEqual(['## Pull requests'])
  expect(headings(rules({ ...none, computer: true }))).toEqual(["## The person's computer"])
  expect(rules({ ...none, archive: 'ask' })).toContain('offering once to archive')
  // A chat another chat started is archived by that one and asks nothing.
  expect(rules({ ...none, archive: 'ask' })).toContain('If another chat started this one, do not offer it')
  expect(rules({ ...none, computer: true })).toContain('A chat that runs other chats does not connect to the computer itself')
  expect(rules({ ...none, computer: true })).toContain('short and plain, one step per call')
  expect(rules({ ...none, archive: 'auto' })).toContain('archive it without asking')
  // Merging: on green by default, on the person's word with 'ask' or a value nobody knows.
  expect(rules({ ...none, pullRequests: true })).toContain('Merge it yourself as soon as it is green')
  expect(rules({ ...none, pullRequests: true, merge: 'ask' })).not.toContain('Merge it yourself')
  expect([undefined, 'green', 'ask', 'gren'].map(mergeMode)).toEqual(['green', 'green', 'ask', 'ask'])
  // Each request for the computer is a dialog: only for what cannot be done without it.
  expect(rules({ ...none, computer: true })).toContain('request one only when the person asked')
  expect(rules({ ...none, pullRequests: true })).not.toContain('computer')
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
