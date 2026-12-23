# Claude on the Stream Deck

**Answer Claude Code from a Stream Deck.** Permissions, questions, suggested answers and Stop, on keys that say what they would do now. For Windows; unofficial, not made by Anthropic or Elgato.

It has three parts, all in this repository:

| Part | Where it runs | What it does |
| --- | --- | --- |
| the mod **stream-deck**, in `mod/` | in every Claude Code chat | tells what the chat waits for and passes the answers on |
| the plugin, in `com.atakan19.claude.sdPlugin/` | in the Stream Deck app | draws the keys |
| the app **Claude Deck**, in `cloud-app/` | in the Claude desktop app | carries chats in the cloud to the keys; not needed for chats on your computer |

It needs no other mod. cockpit 0.9.0 had its own copy of the first part: update it to 0.10.0 or turn off its option `deck`, or two mods answer for one chat.

## Install

```powershell
claude plugin install stream-deck --marketplace Atakan19/claude-stream-deck
```

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

The first command installs the mod. The script builds the plugin and opens it; the Stream Deck app asks whether to install it, and once more for the profile. Chats that were open already take the mod up when they start again.

## The keys

A profile **Claude** for the Stream Deck with 5 × 3 keys, for Stream Deck 7.1 or later, and three keys for any profile of your own:

- **Claude**: how many chats are at work, in the corner. It blinks when Claude waits for you; a press opens what it asks. When nothing waits, a press shows all chats.
- **Limits**: how much of the 5 hour and the 7 day limit is used.
- **Handoff**: Claude saves a note on where the chosen chat stands, then the chat is cleared. It wants a second press, and turns bright from 200k tokens on; the mod's option `handoffAtK` sets another size, 0 takes the key away.

| What is there | What the keys show |
| --- | --- |
| the start page | the Claude key, the chosen chat, the limits, its context, Handoff, four prompts of your own (or the answers Claude suggests), Stop while it works, else a key that opens it in the Claude app |
| all chats | every chat with its state, the waiting ones first. A press opens what it waits for, or makes it the chosen one |
| a permission | whose chat it is, what Claude wants to do, and below it the whole call; Allow, Always allow (where Claude Code offers it), Deny |
| a question | the question above, its choices below. Hold a choice to read what it means. Of several choices, press all you want, then Done. Several questions come one after the other, with Back |
| a suggested answer | the answers Claude proposes at the end of a turn |
| something only the app can answer | that it waits there, and a key that opens the chat in the Claude app |

A press counts only once the keys stood still for 0.6 seconds, so new keys cannot catch a finger already on its way. If an answer did not arrive, the keys say so.

Dictate and Send, and the keys that go to the chat above or below, call a hotkey program on the pipe `\\.\pipe\claude-ui`. Without one those keys do nothing.

Your own prompts, the keys' language (`de` or `en`) and whether the profile comes up by itself when Claude asks (`autoSwitch`, off) are in `.claude-deck\config.json` in your home folder:

```json
{ "language": "en", "autoSwitch": false, "prompts": [{ "name": "Tests", "text": "Run the tests and fix what fails." }] }
```

## Chats in the cloud

A chat in the cloud cannot reach your computer. The app in `cloud-app/` carries it over: a private artifact in your own Claude account, installed as a desktop app. No other server is involved.

1. Have Claude create an artifact named **Claude Deck** from the two files `index.html` and `bridge.js` in that folder, with the capabilities `db` and `desktop`. Keep it private.
2. Open it in the Claude desktop app, install it as an app, open that and press **Verbinden** (connect). It asks for access to your files and uses only the folder `.claude-deck`.
3. Leave it running; its window may be minimized. It closes with the Claude app; the home screen of the keys then says that the cloud is off, and a press there opens it again.

The cloud puts a chat's machine to sleep after about five minutes at rest, also while it waits for you. Until then the keys answer it; after that they say that it sleeps, and one press opens that chat in the Claude app, where any answer wakes it.

The app's own words are German so far.

## How it works

A folder `.claude-deck` in your home folder, no port and no server. Each chat on the computer keeps a file in `sessions\` with what it waits for; the plugin lays an answer into `inbox\<chat>\`, and the chat deletes it before it acts on it. An answer names the ask it is for and is dropped after 15 seconds. Without the plugin there is no such folder and the mod writes nothing.

Cloud chats write the same into the artifact's database, and the app copies it to the folder. An answer to them is signed with a key that the app makes on your computer and keeps in `.claude-deck\cloud-key.json`; a chat obeys only what that key signed, and the mod denies Claude itself any write to that database. To find it, a cloud chat looks every five minutes whether you own an artifact named Claude Deck. Such an answer arrives in a few seconds and is dropped after 45.

So whatever runs as you on that computer could answer too, just as it could change your Claude Code settings. The files hold the call or question that waits, the title and state of the chat and its usage figures, nothing else of the conversation. While an ask is open, a child process that does nothing (`sleep`, on Windows `waitfor`) keeps the wait open; it ends with the answer. Calls to your own computer from a cloud chat, plans and goals are answered in the app only; the keys then say so.

## Tests

```bash
npm run validate && npm test
```
