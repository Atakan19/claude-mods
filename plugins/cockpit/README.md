# cockpit

**The session's numbers in one calm place.** Grey while all is well; yellow or red only when something needs attention.

<p align="center"><img src="assets/cockpit.gif" alt="The cockpit band above the prompt while five agents run and finish (sped up)" width="880"></p>

<p align="center"><img src="assets/cockpit-pane.gif" alt="The cockpit pane: rings for context, 5h and 7d, the repository card, and an Agents tab with one figure per subagent" width="380"></p>

## What you get

- 🎛️ **Band** above the prompt: context, the 5h limit, the prompt cache and running agents at a glance, plus Claude's task list as a progress bar
- 📊 **Pane** beside the chat (`/cockpit`): rings for context, 5h and 7d, your git branch, and tabs for the session tree, agents, changed files and history. Close it and it stays closed until you type `/cockpit`
- 🧾 **Reply line** under each reply: duration, tool calls, context added, cache hit rate
- 🔔 **Sounds and toasts** when Claude is done, needs you (and what for) or fails
- 💬 **Your other chats** (desktop app): the open chat says when another one waits for you, is done or failed. One on the same computer is answered from a card at the foot of the cockpit pane: allow, deny, or pick an answer
- ✋ **Permission and question cards** (desktop app): what Claude asks, at the foot of the cockpit pane, answered with one press; Haiku says in one sentence what the call would do
- 🎚️ **Stream Deck and MX Master 4**: with a [plugin of their own](../../devices) they show and answer what Claude waits for
- 🔁 **Handoff, when you choose**: past 200k context the band recommends `/handoff`. Nothing happens on its own; when it suits, `/handoff` saves a note (where you stopped, next step, facts), clears the context and leaves the pick-up prompt in the box. `/handoff <note>` says where you stand, `/handoff compact` summarises instead of clearing
- 🗂️ **Plans in stages** (optional): Claude reports bigger jobs like a release as their own bars, Build → Deploy → Verify
- 🧩 **Every part switchable** on its own, so you keep only what you want

## Install

```bash
claude plugin install cockpit --marketplace Atakan19/claude-mods
```

In the desktop app: click **+** next to the prompt box → **Plugins** → **Add marketplace** with `Atakan19/claude-mods` → **Add plugin**.

## Take only what you want

Every part has its own option. Set them at install with `--config`, later in `/config`, or under `pluginConfigs.cockpit` in your settings.

Just the pane, nothing in the chat:

```bash
claude plugin install cockpit --marketplace Atakan19/claude-mods --config band=false --config replyLine=false --config spinner=false --config sounds=false --config toasts=false
```

Just the band, no pane:

```bash
claude plugin install cockpit --marketplace Atakan19/claude-mods --config pane=false
```

Everything, but quiet:

```bash
claude plugin install cockpit --marketplace Atakan19/claude-mods --config sounds=false --config toasts=false
```

<details>
<summary><b>All options</b></summary>

| Option | Default | What it switches |
| --- | --- | --- |
| `language` | `auto` | `de` or `en`; `auto` follows Claude Code's own `language` setting, then your system's language. Anything other than German reads English |
| `band` | on | the band above the prompt |
| `pillContext`, `pillLimit`, `pillCache`, `pillAgents` | on | the band's four pills, one by one |
| `plan` | on | Claude's task list as a progress bar |
| `planTool` | off | a progress tool for Claude: plans in stages, one bar each. Costs a few hundred tokens per request, mostly cached |
| `pane` | on | the pane beside the chat |
| `paneRings`, `paneRepo` | on | the pane's rings and its repository card |
| `tabAgents`, `tabFiles` | on | the pane's tabs; with only Session left, the switch disappears |
| `tabHistory` | on | the 🕘 button with the history card and tab |
| `replyLine` | on | the line under each reply |
| `spinner` | on | the tool count in the working line |
| `sounds`, `toasts` | on | the sound and the toast when Claude is done, waits or fails |
| `otherChats` | on | in the open chat, say when another of your chats waits, is done or failed (desktop app) |
| `approve` | on | the cards that answer a permission prompt or a question (desktop app), from another chat of the computer too |
| `cards` | on | the cards for another chat's permission or question, a failed turn; off, toasts alone tell of them |
| `explain` | on | Haiku's sentence on what a call would do and what a turn over 30 seconds came to; a small request each, counted in your usage |
| `deck` | on | lets a Stream Deck or a mouse on this computer show and answer what Claude waits for; does nothing until [their plugin](../../devices) is installed |
| `handoffAtK` | `200` | context size in thousands of tokens from which the band recommends `/handoff` (one toast too); `0` turns the hint and the command off |

</details>

## The parts in detail

<details>
<summary><b>Band</b> · above the prompt</summary>

Pills for context (weather, turn bars), the 5h limit against the clock, the prompt cache and the session's agents. Under them a progress bar for the task list, with a strip per subagent (model, current tool, time). Without a task list the agents get a bar of their own, gone a few seconds after they finish.

</details>

<details>
<summary><b>Pane</b> · beside the chat (<code>/cockpit</code>)</summary>

- **Header:** the model and effort beside 'This session'; three-quarter rings for context, 5h and 7d with the value inside, a tick for how much of the window has passed (on the context ring: 50 %, where a new chat is advised), reset times, a warning when one runs short and a card of details on hover (for context: what fills it).
- **Repository card** (in a git repository): the repository, its branch, commits ahead of and behind the main branch, files and lines changed, and on its ▾ the last commits with their size and age, whether they are pushed and what is not committed.
- **Session tab:** the session as a tree, with its turns and tool calls: the goals set with `/goal` (only when there are any), its task list, the commands and subagents running in the background, and the chats the desktop app started from it. A ring turns while a branch runs and closes green or red, finished branches fade out after three minutes, each group folds shut with its ▾ into one row of small rings, and a press on a card's title folds its details open (status, step, start, duration and, drawn as in the band, the progress bars run during a step; for an agent its task, model and tools; for a subchat its model and whether it is at work, as far as the app's notes about it tell).
- **Agents tab:** every subagent of the session as Clawd, dressed for its role (explorer, designer, tester, reviewer, builder, writer, guide), walking while it runs, with a blinking ! while it waits for you.
- **Files tab:** the files changed, by folder, each on a twig with its type, GitHub's five squares for lines added and removed in a column under the folder's sums, and when; the files only read, folded.
- **History** (the 🕘 button beside 'This session' folds a small card open with the last turns; its 'show all' opens the whole history as a tab): one feed, newest first: each turn with the opening of your prompt and a bar as long as it took, what the tools did to which file and who did it (you or an agent's Clawd), and the compactions and model changes between them.

The tabs show a raised number for running agents and changed files.

</details>

<details>
<summary><b>Plan</b> · in the band and the pane</summary>

Claude's own task list (TaskCreate/TaskUpdate, TodoWrite, or the desktop app's update_plan), read as it changes: the bar's pill shows the current step and the count right of it how many are done, the step list is in the pane; a finished plan leaves a few seconds after its last step, and a new one brings the bar back. A bar's ✕ hides it in the band only; the pane keeps it. No extra tool, no extra tokens. When a step stays active through 15 tool calls (or 3 over ten minutes), its pill turns amber with an hourglass and Claude reads one line after its next tool result asking to update the list if it moved on, once until the list moves.

With `planTool` on, Claude also gets a `progress` tool: for a job in stages it opens a bar of its own, hung under the task list, with a short label per stage (Build, Deploy, Verify) and, where a stage has parts, its sub-steps as dots; a mark between the stages and the current stage and sub-step in the pill, and moves it on as it works. Several can run at once, a subagent's too; a finished one folds away a few seconds later.

</details>

<details>
<summary><b>Reply line, spinner, sounds, toasts</b></summary>

| Part | Where | Shows |
| --- | --- | --- |
| Reply line | under each reply | duration, tool calls, context added, cache hit rate |
| Spinner | the working line | tool calls so far this turn |
| Sounds | | a sound when Claude is done, needs you (a permission dialog, a question) or fails |
| Permission card | at the foot of the pane | the whole call Claude asks permission for, with Allow and Deny for this one call. The app's own dialog stays up; the first answer counts, and the card goes. No card for calls to your own computer or browser (only the app may confirm those), for plans, or for calls too long to show in full |
| Question card | at the foot of the pane | Claude's question with its choices, one press each; several questions come one after the other. Your own words, and questions with several choices at once, go into the app's dialog |
| Notice cards | at the foot of the pane | another chat's permission (with the whole call, Allow and Deny) or question (with its choices), and a failed turn in red with its reason and Continue. A question a turn ends with (the app's suggested answers) is answered there too. A waiting cloud chat gets one that says what it needs; a click on its words opens it, and the card goes with it (of several, those still waiting are back when you are). Cards are small and stand at the right; one with much to read takes the whole width. A card goes when it is answered, closed or over. If the pane was closed, it opens for a card and closes with the last one. Buttons hear a press only after 0.6 seconds, so a new card cannot catch a click meant for something else |
| Toasts | in the chat | Claude done (after a long turn with one sentence on what came of it), waiting for your permission (for which call) or your answer, or failed (with or without sound); another chat waiting, done or failed (see Limits); no toast for what a card in view already says; 5 minutes before the cache lapses; the 5h limit reaching 90% |

</details>

## Make it yours

Fork it, or copy the folder. Each part lives in a file of its own under `hooks/`, so a change stays in one place:

| File | Holds |
| --- | --- |
| `register.tsx` | the wiring: which part runs under which option |
| `i18n.ts` | every word shown, in German and English; add a language by adding a table |
| `band.tsx`, `pills.ts`, `progress.ts` | the band, its pills, the plan bars and agent strips |
| `pane.tsx` | the pane and its tabs |
| `plan.ts`, `reply.tsx`, `spinner.ts` | the task list reader, the reply line, the working line |
| `cards.tsx` | the notice cards and their buttons |
| `chats.ts` | the news of your other chats, and the answers to them |
| `ask.tsx` | what Claude waits for: the permission card, the question card, the toast |
| `deck.ts` | the folder through which a Stream Deck or a mouse shows and answers what waits |
| `brief.ts` | Haiku's sentence |
| `look.ts`, `clawd.ts` | colors and drawings: rings, tree, Clawd's outfits |
| `data.ts`, `state.ts` | what is read from Claude Code and kept for the session |
| `sound.ts`, `sounds/` | the sounds and when they play |

To drop a part for good, delete its line in `register.tsx`. To try your copy:

```bash
claude plugin test .
```

```bash
claude --plugin-dir .
```

## Limits

- The cache lifetime is inferred: 1 hour on a subscription, 5 minutes on an API key. Mods cannot read the real one.
- The app shows a mod's toasts only for the chat you have open, so that chat speaks for the others, up to 10 seconds late. A cloud chat knows all your cloud chats and the local ones with Remote Control on; a local chat knows the other local chats of that computer, named by their folder. While no chat is open, or the open one's cloud machine is asleep, nothing is said; the next chat you open tells what began to wait in the last 15 minutes. A chat that was running before you installed or updated the mod may still run the old version.
- Only chats of the same computer can be answered from another one. A cloud chat's machine shares nothing with the others, so its toast and card say what it waits for, and a click on the card's words opens it. A message from another session would reach it as just that, not as your yes.
- The reply line is matched to its turn by text: two identical replies show the newer line.
- Right after `/compact` the context size is Claude Code's local estimate; the next reply brings the exact one.
- Figures appear after the first reply; the turn history starts over when the mod reloads.

## Privacy

Reads no files of yours. Two kinds of requests leave it, both through the session's own connection to Claude. For Haiku's sentence it sends the call that waits for your permission, or the end of a long turn's reply (off with `explain=false`). And while a cloud chat is open in the desktop app, it asks claude.ai for your own session list every 10 seconds to tell of your other chats (off with `otherChats=false`; it reads each chat's title, status and one-line summary, keeps them in memory only). On your computer it notes each session's folder name, status, what it waits for (the call or question, until it is answered) and Haiku's sentence in a file of its own for the same purpose, dropped after a day. If you installed a [device plugin](../../devices), each chat also notes its title, state, usage figures and what it waits for in `.claude-deck` in your home folder and takes answers from there (off with `deck=false`). It answers a permission prompt or a question only when you press a button on a card or a device, never on its own. The answer to another chat passes through that same file, so a program that may write to Claude Code's own folder on your computer could write one too, as it could change your permission settings there. It adds for Claude only a one-line reminder after a tool result while a task step hangs, with `planTool` on its progress tool, and, when you run `/handoff`, the prompt that asks for the note.

<details>
<summary>Exactly what it reads</summary>

The usage figures Claude Code provides, the subagents' names and models, the names of the tools called, the session's folder and repository, the first line of each prompt you send (for the history, kept in the session only), and a few arguments: the description of a command sent to the background (never the command itself), the task list's step titles, the title of a chat the desktop app starts, the path of a file a tool read or edited and how many lines its arguments held (never the content itself), the arguments of a call that waits for your permission (shown on its card, gone with it), the questions Claude asks with their choices, the last reply of a turn (for Haiku's sentence), and the text of a goal set with `/goal` or proposed by Claude.

In a git repository it runs `git branch`, `git rev-parse`, `git rev-list --count`, `git status --porcelain`, `git diff --shortstat`, `git diff --numstat`, `git diff --no-index --numstat` for new files and `git log -3 --shortstat` in the background after each turn, reading the branch, the commit counts, the last three commit titles and which files changed by how many lines. On Windows a sound is played through PowerShell's sound player.

</details>

## Credits

The band's pills are ported from [token-weather-usage](https://github.com/augiefra/claude-mods)
(Apache-2.0); the bars, agent strips and sounds are taken from
[plan-progress](https://github.com/zycck/claude-mods) (MIT). The pane's palette and bars
follow [session-band](https://github.com/JohnnyVizz/claude-kit) (MIT). See [NOTICE](NOTICE)
and [LICENSE-APACHE-2.0](LICENSE-APACHE-2.0).

## License

MIT, see [LICENSE](LICENSE). The parts taken from other mods keep their own licenses, listed in [NOTICE](NOTICE).
