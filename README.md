# @owenzhao_is_here/dsh-model-quick-select

[简体中文](./README.zh.md) | English

> [DSH Plugins](https://owenzhao.github.io/dsh-plugins/) · my DeepSeek Harness plugin collection

Replaces the composer's model seat (`conversation.input.model`) with a menu that opens on a **Pinned** section followed by **Frequently used**, below a search field, and remembers reasoning effort **per model**.

![The model quick select menu in DSH with Pinned and Frequently used sections](docs/screenshot.png)

*Real macOS app screenshot: the model menu with Pinned and Frequently used sections.*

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

## Use it

1. Click the model control in the composer tool row. The menu opens with the search field, then **Pinned** and **Frequently used**, then every model grouped by provider. The list scrolls as one, so the effort row always stays in view.
2. Pick a model: it switches immediately, at that model's remembered effort or its own default.
3. Change **Effort** from the menu footer to set a different level for the current model; that model remembers it, and neither other models nor existing pins change.
4. Click the pin button on any model row to pin that model at the level the row shows, or to unpin that exact pair. Pinning never switches the model. To keep two levels of one model, pin it, change the effort, then pin it again.

## Limitations

- The ranking counts switches made in this menu, starting from the first one; it does not read the history of sessions that predate the plugin.
- The composer's `conversation.input.model.options` contributions of other plugins are not rendered, because this seat does not declare that child slot. Disable this bundle to get the shipped seat and its child slots back.
- A model without reasoning metadata shows no effort row, exactly like the shipped seat.

## Package

`lib/index.js` is the Host half: one exact route that reads and writes the state file. `lib/client.js` is the seat itself. `cordis.patch.yml` inserts the single Host row; `package.json` declares `dsh.client` so the browser half loads.
