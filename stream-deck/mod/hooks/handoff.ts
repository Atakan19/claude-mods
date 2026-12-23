import type { EngineInterface } from 'claude-code'

// The Handoff key: Claude saves a note, the conversation is cleared, and the prompt that picks it up stands in the box.

const SAVE = [
  'Handoff: the conversation will be cleared after this turn. Save a brief a fresh session can continue from without re-reading.',
  'Start with "Where we stopped": the user\'s last request in their own words, what you answered or did last, and what was about to happen next.',
  'Then: 1. the goal and what done looks like, 2. what is done, 3. the next step, then the other open steps,',
  '4. path:line facts, one each, 5. limits: what not to touch, 6. the test command, first for the files that changed,',
  '7. background runs still going (tests, builds, servers), so they are awaited, never started again;',
  'also decisions with their reasons and open questions. Write it in the language the user writes in.',
  'Save it to your persistent memory as one project memory named "handoff" (replace an older one) and link it in MEMORY.md;',
  'without a memory directory, write HANDOFF.md in the working directory instead. Then answer with one line saying where it is.',
].join(' ')
const RESUME = 'Read the handoff note, start from "Where we stopped", and continue.'

let isSaving = false

export function beginHandoff($: EngineInterface) {
  if (isSaving) return
  isSaving = true
  void $.prompt.submit({ text: SAVE }).catch(() => {
    isSaving = false
  })
}

// The turn that saved the note is over. Without a note nothing is cleared.
export function handoffAfterTurn($: EngineInterface, isAnswered: boolean) {
  if (!isSaving) return
  isSaving = false
  if (!isAnswered) return
  // The command runs once this turn's hooks are done and the session is idle.
  $.clock.after(0, () => {
    void (async () => {
      await $.command.run({ command: 'clear', args: '' })
      // Left in the box, not sent: the person reads it and presses Enter.
      await $.prompt.fill({ text: RESUME })
    })().catch(() => $.ui.toast('Handoff: the note is saved, but the chat could not be cleared.'))
  })
}
