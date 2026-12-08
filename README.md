# dsh-plugin-model-quick-select

English | [中文](README.zh.md)

Replaces the composer's model seat (`conversation.input.model`) with a menu that opens on a **Frequently used** section, and remembers reasoning effort **per model**.

## What it changes

- **Frequently used on top.** The menu opens on up to five models ranked by how often you switched to them, then by how recently you did. The ranking is owned by the Host (`<DSH_HOME>/state/model-quick-select.json`, served on `/model-quick-select`) and bumped by every switch made in this menu — so it survives a restart, which the Desktop page's own `localStorage` does not.
- **Effort is remembered per model.** Switch back to a model and it comes back at the level you gave it. A model you never adjusted keeps **its own default** — the same thing the shipped picker does — so nothing silently inherits a level you set on another provider. A remembered level the model no longer advertises falls back to that model's default.
- **Same seat, same data.** The trigger keeps the shipped shape — icon slot for tight rows, model name, caption-tone effort, chevron. Selection goes through the shared per-session model directory (`ctx.modelDirectories`), so `/model` and this menu always show the same selection.

## Use it

1. Click the model control in the composer tool row. The menu shows **Frequently used** first, then a search field and every model grouped by provider.
2. Pick a model: it switches immediately, at that model's remembered effort or its own default.
3. Change **Effort** from the menu footer to set a different level for the current model; that model remembers it, others are untouched.

## Limitations

- The ranking counts switches made in this menu, starting from the first one; it does not read the history of sessions that predate the plugin.
- The composer's `conversation.input.model.options` contributions of other plugins are not rendered, because this seat does not declare that child slot. Disable this bundle to get the shipped seat and its child slots back.
- A model without reasoning metadata shows no effort row, exactly like the shipped seat.

## Package

`lib/index.js` is the Host half: one exact route that reads and writes the state file. `lib/client.js` is the seat itself. `cordis.patch.yml` inserts the single Host row; `package.json` declares `dsh.client` so the browser half loads.
