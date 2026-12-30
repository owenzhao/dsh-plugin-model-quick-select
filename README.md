# @owenzhao_is_here/dsh-model-quick-select

[简体中文](./README.zh.md) | English

> [DSH Plugins](https://owenzhao.github.io/dsh-plugins/) · my DeepSeek Harness plugin collection

Replaces the composer's model seat (`conversation.input.model`) with a menu that opens on a **Pinned** section followed by **Frequently used**, below a search field, and remembers reasoning effort **per model**. The **agent teamwork** control and model badges that the shipped menu later added are included with the same look and behavior.

![The model quick select menu in DSH with Pinned and Frequently used sections and the current-model button, with DeepSeek official model rows colored green for the off-peak period](docs/screenshot.png)

*Real macOS app screenshot: the model menu with Pinned and Frequently used, plus the current-model button next to the send button; DeepSeek official model rows are green for the off-peak period.*

## Install

```sh
dsh plugin --profile <profile> add @owenzhao_is_here/dsh-model-quick-select
```

Or open **Plugins → Install** in DSH and enter the package name.

## Agent teamwork (synced with the shipped menu)

The bottom of the model menu now has an **Agent teamwork** row that opens the shipped panel with its switch and description. When it is on, the current session's model button shows the blue team mark and accent color exactly like the shipped trigger. Model badges are matched too: a `badge` supplied by the model (for example `1214`) appears after the model name in menu rows and before the name in the current-model button.

![The Agent teamwork row at the bottom of the model menu, with the shipped badge after the model name](docs/team-menu-root.png)

*Real DSH 0.4.0-rc.1 screenshot: the model's `badge` (1214) after its name, and the Agent teamwork row at the bottom of the menu showing Off.*

![The Agent teamwork panel with its switch and shipped description](docs/team-menu-pane.png)

*The panel opened from that row: title, switch and description match the shipped one.*

![The model button showing the blue team mark and blue High after teamwork is enabled](docs/team-enabled.png)

*With teamwork enabled, the model button shows the blue team mark and blue effort; the model name keeps the normal text color.*

![The confirmation dialog when disabling teamwork during a conversation](docs/team-disable-confirm.png)

*When a model has already been selected in the conversation, turning teamwork off first opens the shipped confirmation dialog; Cancel keeps it on, and Confirm turns it off.*

## What it changes

- **Pinned models on top.** Every model row has a pin button, and a pin records the model **and the effort that row showed when you pinned it**. Pinning Max and then pinning High gives two rows for the same model, side by side. A pin also never drifts: changing the current selection's effort afterwards leaves the pinned row exactly as it was. Pinned rows open the menu under a **Pinned** heading, in the order you pinned them, and clicking one selects that model at that level. Pins live in the same Host state file as the ranking, so they survive a restart, and a pinned model is never dropped by the ranking's shortlist pruning.
- **Frequently used below them.** The menu then shows up to five models ranked by how often you switched to them, then by how recently you did. The ranking is owned by the Host (`<DSH_HOME>/state/model-quick-select.json`, served on `/model-quick-select`) and bumped by every switch made in this menu — so it survives a restart, which the Desktop page's own `localStorage` does not.
- **Effort is remembered per model.** Switch back to a model and it comes back at the level you gave it. A model you never adjusted keeps **its own default** — the same thing the shipped picker does — so nothing silently inherits a level you set on another provider. A remembered level the model no longer advertises falls back to that model's default.
- **Same seat, same data.** The trigger keeps the shipped shape — icon slot for tight rows, model name, caption-tone effort, chevron. Selection goes through the shared per-session model directory (`ctx.modelDirectories`), so `/model` and this menu always show the same selection.
- **Model badges.** A model's `badge` is rendered with the shipped `Tag` component: after the name in a menu row and before the name in the current-model button. Its text goes through `ctx.locale.resolveText`, with built-in Chinese and English fallbacks. Models without a badge are unchanged.
- **Agent teamwork.** Shown only on root sessions (subagent sessions have no such row); the entry row, panel width, switch, description, disabled states, Escape / Tab handling and disable confirmation follow the shipped implementation. The enabled state comes from the `agentTeam` projection, toggling calls `remote.agentTeams.setEnabled`, and the new-session default is written to `defaultEnabled` in `configForms("agent-team")`. A failed toggle or a failed default save uses the same Toast as the shipped seat; a failure inside the confirmation dialog appears as a `role="alert"` message.
- **DeepSeek's official model rows are colored by the official price period.** In Beijing time, Monday–Friday 9:00–12:00 and 14:00–18:00 (excluding Chinese public holidays) are peak hours; all other hours, including weekends and Chinese public holidays all day, are off-peak at half the peak price ([official pricing](https://api-docs.deepseek.com/quick_start/pricing/)). DeepSeek Account and DeepSeek API model names, their effort note and the check mark turn green while it is off-peak and red during peak — in Pinned, Frequently used and the full list alike, including the current selection. The current-model button next to the send button follows the price period too, except that while agent teamwork is on for the current session it uses the shipped blue Team accent, and returns to the price colors once teamwork is off. A third-party gateway serving a DeepSeek model (for example Lithosai or Alibaba Cloud Bailian) has its own prices and stays uncolored. The color follows the boundary on its own whether the menu is open or closed, and hover text and screen readers carry the current period. Holiday dates are the State Council's 2026–2027 arrangements; a weekend that is a make-up workday still counts as a weekend.

## Use it

1. Click the model control in the composer tool row. The menu opens with the search field, then **Pinned** and **Frequently used**, then every model grouped by provider. The list scrolls as one, so the effort row always stays in view.
2. Pick a model: it switches immediately, at that model's remembered effort or its own default.
3. Change **Effort** from the menu footer to set a different level for the current model; that model remembers it, and neither other models nor existing pins change.
4. Click the pin button on any model row to pin that model at the level the row shows, or to unpin that exact pair. Pinning never switches the model. To keep two levels of one model, pin it, change the effort, then pin it again.
5. **Agent teamwork** at the very bottom of the menu is a switch for the current session that also becomes the default for new sessions. If a model has already been selected in the conversation, turning it off asks for confirmation first: **Cancel** keeps it enabled and **Confirm** turns it off. A failed toggle or default save shows a toast, and the session's switch reflects what the server accepted.

## Limitations

- The ranking counts switches made in this menu, starting from the first one; it does not read the history of sessions that predate the plugin.
- This seat declares none of the `conversation.input.model` child slots (`label`, `teamIcon`, `options`, `pane`), so controls added there by other plugins, custom model labels and replacement team icons are not rendered. The plugin implements the shipped badge fallback, team icon, row, panel and confirmation dialog itself. Disable this bundle to get the shipped seat and all of its child slots back.
- The teamwork entry depends on the running DSH providing the `agentTeam` projection, `remote.agentTeams` and `configForms("agent-team")`. On an older DSH without them the entry is not shown; the rest of the menu keeps working.
- A model without reasoning metadata shows no effort row, exactly like the shipped seat.
- The Chinese public holiday table behind the price colors is built through 2027 (the State Council announces the next year's arrangement each year); update the table in `lib/client.js` when the official schedule changes or a new year's arrangement is published.

## Maintenance: tracking the shipped model menu

This plugin aims to stay in step with the installed DSH model menu and currently matches **DSH 0.4.0-rc.1**. Team capabilities such as the switch, projections and config form are called at runtime from the shipped implementation rather than copied; appearance, interaction, copy and badge handling are aligned item by item with the official packages at the time. A weekly scheduled check in this repository compares the plugin against the official code inside the installed app:

- `dsh-client-ui-model-selection`: `ModelSelect`, `ModelSelect.module.css`, the seat declaration and its standard props.
- `dsh-client-ui-agent-team`: `TeamModeToggle`, `TeamModelIcon`, the disable confirmation, locales and the trigger styles with teamwork on.
- The `conversation.input.model` child slots (`label`, `teamIcon`, `options`, `pane`) and the slot catalog, plus any child slots or props the official menu adds.
- The related `agentTeam` / `modelSelection` projections, `remote.agentTeams` and `configForms("agent-team")`.

When something changes, the scheduled check makes the smallest sync edit in `lib/client.js`, runs the syntax check and tests, verifies against the real UI, and updates both READMEs and screenshots. It only inspects and reports; it does not commit, push or publish.

## Package

`lib/index.js` is the Host half: one exact route that reads and writes the state file. `lib/client.js` is the seat itself. `cordis.patch.yml` inserts the single Host row; `package.json` declares `dsh.client` so the browser half loads.
