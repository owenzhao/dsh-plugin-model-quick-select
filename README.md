# @owenzhao_is_here/dsh-model-quick-select

[简体中文](./README.zh.md) | English

> [DSH Plugins](https://owenzhao.github.io/dsh-plugins/) · my DeepSeek Harness plugin collection

Replaces the composer's model seat (`conversation.input.model`) with a menu that opens on a **Pinned** section followed by **Frequently used**, below a search field, and remembers reasoning effort **per model**.

![The model quick select menu in DSH with Pinned and Frequently used sections and the current-model button, with DeepSeek official model rows colored green for the off-peak period](docs/screenshot.png)

*Real macOS app screenshot: the model menu with Pinned and Frequently used, plus the current-model button next to the send button; DeepSeek official model rows are green for the off-peak period.*

## Install

```sh
dsh plugin --profile <profile> add @owenzhao_is_here/dsh-model-quick-select
```

Or open **Plugins → Install** in DSH and enter the package name.

## What it changes

- **Pinned models on top.** Every model row has a pin button, and a pin records the model **and the effort that row showed when you pinned it**. Pinning Max and then pinning High gives two rows for the same model, side by side. A pin also never drifts: changing the current selection's effort afterwards leaves the pinned row exactly as it was. Pinned rows open the menu under a **Pinned** heading, in the order you pinned them, and clicking one selects that model at that level. Pins live in the same Host state file as the ranking, so they survive a restart, and a pinned model is never dropped by the ranking's shortlist pruning.
- **Frequently used below them.** The menu then shows up to five models ranked by how often you switched to them, then by how recently you did. The ranking is owned by the Host (`<DSH_HOME>/state/model-quick-select.json`, served on `/model-quick-select`) and bumped by every switch made in this menu — so it survives a restart, which the Desktop page's own `localStorage` does not.
- **Effort is remembered per model.** Switch back to a model and it comes back at the level you gave it. A model you never adjusted keeps **its own default** — the same thing the shipped picker does — so nothing silently inherits a level you set on another provider. A remembered level the model no longer advertises falls back to that model's default.
- **Same seat, same data.** The trigger keeps the shipped shape — icon slot for tight rows, model name, caption-tone effort, chevron. Selection goes through the shared per-session model directory (`ctx.modelDirectories`), so `/model` and this menu always show the same selection.
- **DeepSeek's official model rows are colored by the official price period.** In Beijing time, Monday–Friday 9:00–12:00 and 14:00–18:00 (excluding Chinese public holidays) are peak hours; all other hours, including weekends and Chinese public holidays all day, are off-peak at half the peak price ([official pricing](https://api-docs.deepseek.com/quick_start/pricing/)). DeepSeek Account and DeepSeek API model names, their effort note and the check mark turn green while it is off-peak and red during peak — in Pinned, Frequently used and the full list alike, including the current selection and the current-model button next to the send button. A third-party gateway serving a DeepSeek model (for example Lithosai or Alibaba Cloud Bailian) has its own prices and stays uncolored. The color follows the boundary on its own whether the menu is open or closed, and hover text and screen readers carry the current period. Holiday dates are the State Council's 2026–2027 arrangements; a weekend that is a make-up workday still counts as a weekend.

## Use it

1. Click the model control in the composer tool row. The menu opens with the search field, then **Pinned** and **Frequently used**, then every model grouped by provider. The list scrolls as one, so the effort row always stays in view.
2. Pick a model: it switches immediately, at that model's remembered effort or its own default.
3. Change **Effort** from the menu footer to set a different level for the current model; that model remembers it, and neither other models nor existing pins change.
4. Click the pin button on any model row to pin that model at the level the row shows, or to unpin that exact pair. Pinning never switches the model. To keep two levels of one model, pin it, change the effort, then pin it again.

## Limitations

- The ranking counts switches made in this menu, starting from the first one; it does not read the history of sessions that predate the plugin.
- The composer's `conversation.input.model.options` contributions of other plugins are not rendered, because this seat does not declare that child slot. Disable this bundle to get the shipped seat and its child slots back.
- A model without reasoning metadata shows no effort row, exactly like the shipped seat.
- The Chinese public holiday table behind the price colors is built through 2027 (the State Council announces the next year's arrangement each year); update the table in `lib/client.js` when the official schedule changes or a new year's arrangement is published.

## Package

`lib/index.js` is the Host half: one exact route that reads and writes the state file. `lib/client.js` is the seat itself. `cordis.patch.yml` inserts the single Host row; `package.json` declares `dsh.client` so the browser half loads.
