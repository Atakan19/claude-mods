# tidy

House rules for every Claude Code session:

- **Working on its own:** Claude carries a task to its end instead of asking about every next step. It still asks for real decisions and before anything hard to undo (data, money, publishing, access).
- **Worktrees:** once the work in a worktree has landed, Claude removes the worktree and its local branch.
- **Chats:** once a chat is finished, Claude offers to archive it. Chats it started itself are archived when they are done, so those do not ask.
- **Pull requests:** Claude opens one for finished work, watches it, fixes failing checks, conflicts and review comments, and **merges it once everything is green**. Where no check runs for a change, it runs the project's own tests first. It asks when the merge itself sets off something hard to undo. With `merge=ask` merging always takes your word.
- **Your computer:** a cloud session asks to use your computer only when you want something done there or the task cannot be finished without it, not for an extra check. You confirm each request in the app, once per session; no setting skips that dialog. A chat that runs other chats leaves that work to a separate chat, because once it is connected to your computer, messages from the others can need your approval. It keeps PowerShell commands there short and plain, because Claude Code always asks about one it cannot fully check. With `computer=false` this rule is gone. This needs "Let cloud sessions use this computer" in the desktop app's Remote Control settings.

A project's own instructions win where they are more specific.

tidy adds these rules to the system prompt (about 1,200 tokens). It runs no command and deletes nothing itself; Claude does the cleanup with its usual tools and permissions. The rules are instructions, not a lock: Claude can still miss one.

## What stays

- Worktrees with uncommitted, untracked or unpushed work, with ignored files worth keeping, or in use by a server, container or other session.
- Worktrees this session did not make. A clean, merged one can still be a running checkout, so Claude only mentions it.
- Other chats. Claude never deletes a chat, it only archives.

## Install

On a computer:

```bash
claude plugin install tidy --marketplace Atakan19/claude-mods
```

For cloud sessions, add it to your account at [claude.ai/customize/plugins](https://claude.ai/customize/plugins). It applies to sessions started after that.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `independent` | `true` | The rule for working on its own |
| `worktrees` | `true` | The worktree rule |
| `archive` | `ask` | `ask`: offer to archive a finished chat. `auto`: archive it without asking. `off`: no rule |
| `pullRequests` | `true` | The pull request rule |
| `merge` | `green` | `green`: merge its own pull request once everything is green. `ask`: merging takes your word |
| `computer` | `true` | The rule for your computer |

A plain terminal session has nothing to archive with, so Claude skips that rule there.
