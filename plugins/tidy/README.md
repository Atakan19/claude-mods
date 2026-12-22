# tidy

House rules for every Claude Code session:

- **Worktrees:** once the work in a worktree has landed, Claude removes the worktree and its local branch.
- **Chats:** once a chat is finished, Claude offers to archive it. Chats it started itself are archived when they are done.
- **Pull requests:** Claude watches a pull request it opened and fixes failing checks, conflicts and review comments. It does not merge on its own.
- **Your computer:** a cloud session asks to use your computer when a task needs something only it has. You confirm each request in the app. This needs "Let cloud sessions use this computer" in the desktop app's Remote Control settings.

A project's own instructions win where they are more specific.

tidy adds these rules to the system prompt (about 800 tokens). It runs no command and deletes nothing itself; Claude does the cleanup with its usual tools and permissions. The rules are instructions, not a lock: Claude can still miss one.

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
| `worktrees` | `true` | The worktree rule |
| `archive` | `ask` | `ask`: offer to archive a finished chat. `auto`: archive it without asking. `off`: no rule |
| `pullRequests` | `true` | The pull request rule |
| `computer` | `true` | The rule for your computer |

A plain terminal session has nothing to archive with, so Claude skips that rule there.
