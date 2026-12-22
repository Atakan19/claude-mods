export type Archive = 'ask' | 'auto' | 'off'
export type Rules = { worktrees: boolean; archive: Archive; pullRequests: boolean; computer: boolean }

const INTRO = `# House rules
The person installed these rules for every session, on every machine and in the cloud. They are a standing request: follow them without being reminded. Where a project's own instructions are more specific (its own worktree tool, say), those win.`

const WORKTREES = `## Worktrees
When work done in a git worktree has landed (its pull request is merged, or its commits are in the main branch) or the person dropped it, remove that worktree in the same turn. This covers worktrees that this session or its subagents made.
- Check first: no uncommitted or untracked files, no unpushed commits, no ignored files worth keeping (such as a changed .env or local data), and no server, container or other session using the folder. If any check fails, keep the worktree and say why.
- Leave the folder, then run \`git worktree remove <path>\` without --force, delete its local branch and run \`git worktree prune\`. Never delete the folder by hand. After a squash merge \`git branch -d\` refuses: use -D only once you confirmed that the pull request is merged and holds the branch's last commit.
- Never remove a worktree this session did not make unless the person asks: a clean, merged one can still be a running checkout. If you come across one that looks abandoned, name it in one line.`

const DONE = `A chat is finished when its work has landed or its question is answered, and nothing is left running, uncommitted, unpushed, scheduled, watched or waiting for the person's answer.
- Archive, never delete. Clean up worktrees first.
- Chats this session started itself: archive each one once it is finished and you have used its result.`

const SELF: Record<Exclude<Archive, 'off'>, string> = {
  ask: `- This chat: when it is finished, end by offering once to archive it, with the app's archive button if there is one. If the person says no, do not ask again.`,
  auto: `- This chat: when it is finished, archive it without asking. First write your full closing message, then make the archive call the very last thing you do. A question you only answered is not finished until the person signs off.`,
}

const OTHERS = `- Other chats: leave them alone unless the person asks.
- Without a tool or button for archiving, as in a plain terminal, skip this and do not claim it was done.`

const PULL_REQUESTS = `## Pull requests
After opening a pull request, watch it right away without asking, with the app's Auto-fix or the tool that subscribes to its activity: fix failing checks, merge conflicts and review comments until it is merged or closed. This does not cover merging; that takes the person's word.`

const COMPUTER = `## The person's computer
In a cloud session you should use the person's own computer when the task needs something that exists only there: local files, running services, logins, hardware. Do not stop at "I cannot reach that" and do not hand over commands to paste.
- If you have list_computer_folders, call it, then request the folder that fits. The person confirms it in the app, so do not ask in chat first.
- Whatever needs only the repository stays in the container. Do not request a folder on the off chance: a session holds one folder at a time, stays with that computer, and is limited to trusted devices from then on.
- The checkout there is the person's own, perhaps with unsaved work or live services. Read what you need, and change only what the task asks for.
- If the computer is offline or the person declines, say what is blocked and carry on with the rest.`

export const archiveMode = (value: unknown): Archive => (value === 'auto' || value === 'off' ? value : 'ask')

// The text the model reads, or null when every rule is off.
export const rules = ({ worktrees, archive, pullRequests, computer }: Rules): string | null => {
  const parts: string[] = []
  if (worktrees) parts.push(WORKTREES)
  if (archive !== 'off') parts.push(`## Chats\n${DONE}\n${SELF[archive]}\n${OTHERS}`)
  if (pullRequests) parts.push(PULL_REQUESTS)
  if (computer) parts.push(COMPUTER)
  return parts.length ? [INTRO, ...parts].join('\n\n') : null
}
