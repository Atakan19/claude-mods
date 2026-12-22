<div align="center">

<img src="plugins/cockpit/assets/logo.svg" alt="cockpit: three rings for context, the 5-hour limit and the 7-day limit" width="170">

# claude-mods

**See what your Claude Code session is doing.**<br>
**cockpit** puts context size, the 5-hour limit, the prompt cache and your running agents in one calm band above the prompt.

[![CI](https://github.com/Atakan19/claude-mods/actions/workflows/ci.yml/badge.svg)](https://github.com/Atakan19/claude-mods/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757.svg)](https://docs.claude.com/en/docs/claude-code/plugins)

[Install](#install) · [What you get](#what-you-get) · [Options](plugins/cockpit#take-only-what-you-want) · [Contributing](CONTRIBUTING.md)

<img src="plugins/cockpit/assets/cockpit.gif" alt="The cockpit band above the prompt while five agents run and finish (sped up)" width="860">

<sub>The band while five subagents start, run and finish. Shown at 2×.</sub>

</div>

## Install

```bash
claude plugin install cockpit --marketplace Atakan19/claude-mods
```

<sub>In the desktop app: click **+** next to the prompt box → **Plugins** → **Add marketplace** with `Atakan19/claude-mods` → **Add plugin**.</sub>

Once installed, cockpit works on its own. Nothing needs to be called by hand; the pane opens with `/cockpit`.

## What you get

**🎛️ Band** above the prompt<br>
Context, the 5h limit, the prompt cache and running agents at a glance, plus Claude's task list as a progress bar.

**📊 Pane** beside the chat<br>
Rings for context, 5h and 7d, your git branch, and tabs for the session tree, agents, changed files and history.

**🧾 Reply line** under each reply<br>
Duration, tool calls, context added, cache hit rate.

**🔔 Sounds and toasts**<br>
When Claude is done, needs you or fails. In the desktop app you can allow or deny a permission right beside the chat.

**🧩 Every part switchable**<br>
Grey while all is well, yellow or red only when something needs attention. Keep only what you want.

<div align="center">

<img src="plugins/cockpit/assets/cockpit-pane.gif" alt="The cockpit pane: rings for context, 5h and 7d, the repository card and an Agents tab with one figure per subagent" width="340">

</div>

## Up close

<table>
<tr>
<td width="50%"><img src="plugins/cockpit/assets/gallery-rings.png" alt="Rings for context, the 5-hour and the 7-day limit, and the repository card"></td>
<td width="50%"><img src="plugins/cockpit/assets/gallery-agents.png" alt="The Agents tab with one figure per subagent"></td>
</tr>
<tr>
<td width="50%"><img src="plugins/cockpit/assets/gallery-session.png" alt="The session tree with tasks and background agents"></td>
<td width="50%"><img src="plugins/cockpit/assets/gallery-toast.png" alt="The reply line under a reply and the toast when Claude is done"></td>
</tr>
</table>

## Take only what you want

Every part of cockpit has its own option. Set it at install with `--config name=value`, later in `/config`, or under `pluginConfigs.cockpit` in your Claude Code settings. Just the band, no pane:

```bash
claude plugin install cockpit --marketplace Atakan19/claude-mods --config pane=false
```

The full option table is in the [cockpit README](plugins/cockpit#take-only-what-you-want).

## Also here: tidy

A small mod without any UI. It gives Claude the same house rules in every session, on your computers and in the cloud: work on its own instead of asking at every step, clean up finished worktrees and chats, look after its pull requests and merge them once green, use your computer only when a task cannot be done without it. See the [tidy README](plugins/tidy).

```bash
claude plugin install tidy --marketplace Atakan19/claude-mods
```

## Also here: Stream Deck and MX Master 4

Two plugins that bring Claude's permissions, questions and suggested answers onto the keys of a Stream Deck and into the Actions Ring of an MX Master 4, on Windows. They work together with cockpit. See [devices](devices).

## Compatibility

Developed and tested against Claude Code **2.1.355**, in the terminal and the desktop app. cockpit uses Claude Code's plugin and mod API, so older versions may lack parts of it; put `claude --version` in any bug report.

<details>
<summary><b>Build your own mod</b></summary>

<br>

Every mod has the same shape, so you can copy one as a starting point:

```
.claude-plugin/marketplace.json   catalog read by /plugin marketplace add
plugins/<mod>/
  .claude-plugin/plugin.json      manifest and /config options
  hooks/register.tsx              wiring only
  hooks/*.ts(x)                   one file per part
  types/index.d.ts                $.state contract
  tests/*.test.tsx                claude plugin test
```

To work on a mod:

```bash
claude plugin validate plugins/cockpit
```

```bash
claude plugin test plugins/cockpit
```

```bash
claude --plugin-dir plugins/cockpit
```

</details>

## Contributing and license

Issues and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). MIT, see [LICENSE](LICENSE). Code a mod takes from elsewhere keeps its own license, named in that mod's `NOTICE`.
