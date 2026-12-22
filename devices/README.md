# Devices

**Answer Claude Code from a Stream Deck or an MX Master 4.** Permissions, questions, suggested answers and Stop, on keys that say what they would do now. For Windows; unofficial, not made by Anthropic, Elgato or Logitech.

Both plugins need the [cockpit](../plugins/cockpit) mod, 0.8.0 or later: it tells them what your chats wait for and passes the answers on. The two do not need each other.

## Stream Deck

A profile **Claude** for the Stream Deck with 5 × 3 keys, for Stream Deck 7.1 or later. When Claude asks something, the profile comes up by itself, whatever profile is open, and once you answered the one before it comes back.

| What is there | What the keys show |
| --- | --- |
| nothing waits | up to four chats with their state, the 5h limit, four prompts of your own, Stop |
| a permission | what Claude wants to run, over two rows; Allow, Always allow (where Claude Code offers it), Deny |
| a question | the question above, its choices below. Hold a choice to read what it means. Of several choices, press all you want, then Done. Several questions come one after the other, with Back |
| a suggested answer | the answers Claude proposes at the end of a turn |
| a dialog in the app | for chats in the cloud: the buttons of the permission dialog the Claude app shows right now |

A press counts only once the keys stood still for 0.6 seconds, so new keys cannot catch a finger already on its way. If an answer did not arrive, the keys say so.

```powershell
powershell -ExecutionPolicy Bypass -File devices\streamdeck\install.ps1
```

The script builds the plugin and opens it; the Stream Deck app asks whether to install it, and once more for the profile. There is also a key **Claude status** for your other profiles: it shows whether Claude works or waits, and opens the Claude profile.

Dictate and Send, and the keys that go to the chat above or below, call a hotkey program on the pipe `\\.\pipe\claude-ui`. Without one those keys do nothing.

Your own prompts, the keys' language (`de` or `en`) and whether the profile comes up by itself are in `.claude-deck\config.json` in your home folder:

```json
{ "language": "en", "autoSwitch": true, "prompts": [{ "name": "Tests", "text": "Run the tests and fix what fails." }] }
```

## MX Master 4

Actions for the Actions Ring and the mouse's buttons, and a tap in the hand when Claude needs you, is done after a longer turn, or failed.

| Action | What it does |
| --- | --- |
| Allow, Deny, Always allow | answer a permission |
| Answer 1 to 4 | the choices of a question, or the answers Claude suggests; the label is the answer itself. Of several choices, Allow becomes Done |
| Stop | ends the turn that runs |

```powershell
powershell -ExecutionPolicy Bypass -File devices\logi\install.ps1
```

It needs Logi Options+. The script compiles the plugin against the library Logi Options+ brings along; without a .NET 10 SDK it fetches Microsoft's into a temporary folder, checks it and deletes it afterwards, together with Logitech's packing tool from NuGet, which writes the checksums Logi Options+ asks for. Then put the actions into the Actions Ring in Logi Options+; they are listed under **Claude Deck**. Chats in the cloud are not on the mouse.

## How it works

A folder `.claude-deck` in your home folder, no port and no server. Each chat on the computer keeps a file in `sessions\` with what it waits for; a device lays its answer into `inbox\<chat>\`, and the chat deletes it before it acts on it. An answer names the ask it is for and is dropped after 15 seconds. Without a device plugin there is no such folder and cockpit writes nothing; `deck=false` turns it off.

So whatever runs as you on that computer could answer too, just as it could change your Claude Code settings. The files hold the call or question that waits, the title and state of the chat and its usage figures, nothing else of the conversation.

## Tests

```bash
npm run test:devices
```
