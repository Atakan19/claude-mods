export type Archive = 'ask' | 'auto' | 'off'
export type Merge = 'green' | 'ask'
export type Rules = { independent: boolean; worktrees: boolean; archive: Archive; pullRequests: boolean; merge: Merge; computer: boolean }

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
  ask: `- This chat: when it is finished, end by offering once to archive it, with the app's archive button if there is one. If the person says no, do not ask again. If another chat started this one, do not offer it: that chat archives it.`,
  auto: `- This chat: when it is finished, archive it without asking. First write your full closing message, then make the archive call the very last thing you do. A question you only answered is not finished until the person signs off.`,
}

const OTHERS = `- Other chats: leave them alone unless the person asks.
- Without a tool or button for archiving, as in a plain terminal, skip this and do not claim it was done.`

const INDEPENDENT = `## Working on your own
The person does not want to confirm every step. Carry a task through to its end, and do not close with "Shall I …?" about the obvious next step: take it and say that you did.
- Between reasonable options pick the best one, name it in one line and go on. Do a remaining check or test run yourself instead of listing it as still to do.
- Ask only when the answer is the person's alone and changes the result, or before something hard to undo that they did not ask for: deleting data, spending money or acting on live accounts, publishing or sending to others, changing access or secrets. Collect such questions and ask once, while the rest goes on.
- This never overrides a permission prompt, a refusal or a "wait" from the person.`

const PULL_REQUESTS = `## Pull requests
This is the person's explicit, standing request to open, watch and (as below) merge pull requests for work they asked for. It counts as the request that other instructions wait for.
- In a repository that works with pull requests, open one once the work is done and tested.
- Watch it right away, with the app's Auto-fix or the tool that subscribes to its activity: fix failing checks, merge conflicts and review comments until it is merged or closed.`

const MERGE: Record<Merge, string> = {
  green: `- Merge it yourself as soon as it is green. Do not ask "Shall I merge?" or "Shall I watch it?". Green means: every check passed on the latest commit, no conflict, no requested change or review thread open, and what you said still needed testing is tested.
- No check runs for this change (only a script or docs, say)? Then run the project's own tests or checks for what changed; when they pass, it is green. If you cannot do a step that the change really needs tested, leave the pull request open and say which one and why.
- Never merge with a check red or still running, and never bypass a branch protection or skip a test to get there.
- Ask before merging only when the merge itself sets off something hard to undo (deletes or migrates data, moves money or live trades, publishes a release), when the person told you to wait, or when someone else opened the pull request.
- After the merge, check that the main branch is still green, clean up, and report it in one line.`,
  ask: `- This does not cover merging; that takes the person's word.`,
}

const COMPUTER = `## The person's computer
In a cloud session every request for a folder on the person's computer stops them with a dialog, and each new session has to ask again. So request one only when the person asked for something on their computer, or when the result they asked for cannot be reached without it: local files, running services, logins, hardware.
- Finish everything the container can do first. A check, a test run or a look at local files that would only be nice to have is no reason: leave it out and name it in one line.
- When it is needed, do not stop at "I cannot reach that" and do not hand over commands to paste: call list_computer_folders if you have it, then request the folder that fits, once. The dialog is the question, so do not ask in chat first.
- A chat that runs other chats does not connect to the computer itself: from then on their messages to it can each need the person's approval. Give that part to one separate chat.
- A session holds one folder at a time, stays with that computer, and is limited to trusted devices from then on.
- Write each PowerShell command there short and plain, one step per call, so that it can be checked: a script with parentheses, loops or try blocks always stops the person with a dialog, as does a command that names keys, sign-ins or settings files. Look only at what the task needs.
- The checkout there is the person's own, perhaps with unsaved work or live services. Read what you need, and change only what the task asks for.
- If the computer is offline or the person declines, say what is blocked and carry on with the rest.`

export const archiveMode = (value: unknown): Archive => (value === 'auto' || value === 'off' ? value : 'ask')

// Anything but the known word asks: a typo must not turn merging on.
export const mergeMode = (value: unknown): Merge => (value === undefined || value === 'green' ? 'green' : 'ask')

// The text the model reads, or null when every rule is off.
export const rules = ({ independent, worktrees, archive, pullRequests, merge, computer }: Rules): string | null => {
  const parts: string[] = []
  if (independent) parts.push(INDEPENDENT)
  if (worktrees) parts.push(WORKTREES)
  if (archive !== 'off') parts.push(`## Chats\n${DONE}\n${SELF[archive]}\n${OTHERS}`)
  if (pullRequests) parts.push(`${PULL_REQUESTS}\n${MERGE[merge]}`)
  if (computer) parts.push(COMPUTER)
  return parts.length ? [INTRO, ...parts].join('\n\n') : null
}
