# Changelog

All notable changes to this repository. Each mod also has its own version in its `plugin.json`.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed
- **tidy** 0.3.2: a chat that another chat started no longer offers to archive itself, and a chat that runs others does not connect to your computer, so their messages to it need no approval. PowerShell commands on your computer stay short and plain, because one that cannot be fully checked always asks.
- **tidy** 0.3.1: cloud sessions ask for your computer only when you want something done there or the task cannot be finished without it, no longer for a check before a merge.
- **repository**: `.claude/settings.json` allows merging this repository's pull requests without asking, on a computer where the folder is trusted. Cloud sessions ignore it.
- **cockpit** 0.8.0: a sound is all that tells of the end of a turn. The cards at the lower right of the pane and the toasts are gone (this chat and others done, waiting or failed; cache; 5h limit; handoff hint; only a `/handoff` that failed still says so), and with them Haiku's sentence, the sound for a permission or a question, and the options `cards`, `approve`, `explain` and `toasts`. Other cloud chats are still heard in the open one; the band still shows context, limit, cache and the handoff hint.
- **cockpit** 0.7.1: the cards stand at the lower edge of the pane and move down when one goes. A click on a cloud chat's card opens the chat and takes the card away.
- **cockpit** 0.7.0: the cards are small and stand at the lower right of the cockpit pane. A click on the words opens a cloud chat, in place of a link of its own. What a card in view says no longer comes as a toast too.

### Added
- **cockpit** 0.10.0: a suggestion for your next message after every turn, dim in the empty prompt box; Tab takes it. The app's own guess stays where it has one; otherwise it is the first answer Claude suggests, else a guess of Haiku's. One that came while no app was open is there when you come back. Off with `suggest=false`.
- **devices**: a plugin for the Stream Deck with a Claude profile of 5 × 3 keys. A Claude key shows how many chats are at work and blinks when one waits; a press opens it. It answers permissions, questions (several at once, several choices too) and suggested answers; limits, handoff, Stop and prompts of your own as well. Chats in the cloud come along through **Claude Deck**, a small app of your own. Windows only. See [devices](devices).
- **cockpit** 0.9.0: tells a Stream Deck on your computer what Claude waits for and takes its answers, for chats on the computer and in the cloud. Does nothing until the Stream Deck plugin is set up. Off with `deck=false`.
- **cockpit** 0.6.0: the cards stand at the foot of the cockpit pane. A cloud chat's card opens it with one click. A question a turn ends with is answered from another chat of the computer with the answers Claude suggests. An answer that did not arrive is said.
- **cockpit** 0.5.0: a chat of the same computer that waits can be allowed, denied or answered from the open chat, on a card on top of the cockpit pane (desktop app). This chat's own permission card moved there from its own tab. A failed turn stays there with its reason and a Continue button. Questions get a card there too, and Haiku says in one sentence what a call would do and what a long turn came to. Off with `cards=false`, `explain=false`.
- **cockpit** 0.4.0: toasts about your other chats. The app shows a mod's toasts only for the open chat, so a chat that waited in the background said nothing; now the open chat says when another one waits, is done or failed. Off with `otherChats=false`.
- **tidy** 0.3.0: two changes for fewer questions. `independent`: Claude takes the obvious next step instead of asking, and asks only for real decisions and before anything hard to undo. `merge`: Claude merges its own pull request once everything is green (default `green`; `ask` keeps the old behaviour), and opens and watches it without asking.
- **cockpit** 0.3.0: the toast says what Claude waits for (a permission and for what, a question, a confirmation in the app), for subagents too. In the desktop app a permission also gets a card beside the chat with Allow and Deny; whichever is answered first counts, the card or the app's own dialog. Off with `approve=false`. Not for calls to your own computer, which only the app may confirm.
- **tidy** 0.2.0: two more rules, each with its own option. `pullRequests`: Claude watches the pull requests it opens and fixes what fails. `computer`: cloud sessions ask to use your computer when a task needs something only it has. A project's own, more specific instructions win over all rules.
- **tidy** 0.1.0: puts two rules into every session's system prompt. Claude removes the worktrees it made once their work has landed, and offers to archive a finished chat (`archive=auto`: does it without asking).

### Fixed
- **cockpit** 0.5.1: news about other chats no longer goes to nobody. After the app was quit once, a chat took itself for open forever and used up the news in the background. Now it notices when it is left, and on coming back tells what began to wait meanwhile. A waiting cloud chat also gets a card that stays until it was answered.
- **cockpit** 0.3.0: context size and breakdown are counted again right after `/compact`, an automatic compaction, `/clear`, `/resume`, `/rewind` and `/model`; before, the old size stayed until the next reply.
- **cockpit** 0.3.0: a compaction Claude Code only prepares ahead of time no longer shows up in the history.

## [0.2.0] - 2026-12-22

### Added
- **cockpit** 0.2.0: `/handoff`. Past `handoffAtK` (default 200k) the band recommends it and one toast says so; nothing runs on its own. `/handoff [compact] [note]` saves a note starting with where you stopped, then clears (or compacts) and leaves the pick-up prompt unsent in the box.

### Fixed
- **cockpit** 0.2.0: a pane you close by hand stays closed, also in later sessions, until you type `/cockpit` (on `main` as 0.1.1 since 2026-12-12, together with `/handoff`).
- **cockpit** 0.2.0: no more type warnings from `claude plugin validate`.

## [0.1.0] - 2026-11-12

First public release.

### Added
- **cockpit** 0.1.0: band above the prompt, detail pane, reply line, sounds and toasts, optional plan tool; German and English; every part switchable.
- Marketplace manifest, MIT license, CI (validate and test), contributing and security docs, issue templates.
