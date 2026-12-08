/**
 * Browser half of dsh-plugin-model-quick-select.
 *
 * The shipped composer model seat is registered into the `single` slot
 * `conversation.input.model`; a dynamically registered entry is given a lower
 * priority than a shipped one, so registering the same slot here REPLACES that
 * seat in place: same position, same trigger look, different menu.
 *
 * Three behaviours differ from the shipped seat:
 *
 *   1. The menu opens on a 「置顶」 section and then a 「常用」 one: pins are the
 *      models the user put there explicitly, and 「常用」 holds the models this
 *      machine actually used, ranked by switch count and then by recency. The
 *      ranking lives on the Host (`/model-quick-select`, a state file), not in
 *      web storage — the Desktop page runs on a custom scheme whose
 *      `localStorage` is empty again after a restart. Every switch made here
 *      bumps it, so the section follows real usage instead of a fixed list.
 *   2. The reasoning effort is remembered PER MODEL: a model you switched back
 *      to comes back at the level you gave it, and a model you never adjusted
 *      keeps its own default, exactly like the shipped picker. A remembered
 *      level the model no longer advertises is dropped for that model's
 *      default, so a provider can never be sent a level it would reject.
 *   3. Every model row carries a pin button. Pinned models sit above 「常用」 in
 *      the order they were pinned and stay there until unpinned; each pinned
 *      row shows that model's own current effort, not one level shared by the
 *      section. The pin lives in the same Host state file, so it outlives a
 *      restart exactly like the ranking does.
 *
 * The search field stays at the top and the pinned, frequent and provider lists
 * share one scroll region, so the effort cell stays visible however many models
 * are pinned.
 *
 * Data and submission reuse the ONE per-session directory the shipped seat and
 * the `/model` command share (`ctx.modelDirectories`), so a switch made here is
 * what both of them show next, and this menu is never a second source of truth.
 */
window.__ModuleLoader__.load({
	id: "dsh-plugin-model-quick-select",
	factory: (require) => {
		const React = require("react");
		const { createPortal } = require("react-dom");
		const primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		const h = React.createElement;

		const NS = "model-quick-select";
		/** Host route that owns the ranking and the per-model effort records. */
		const STORE_KEY = "/model-quick-select";
		/** How many rows the 「常用」 section shows. */
		const FREQUENT_ROWS = 5;

		const DICTS = {
			zh: {
				"trigger.fallback": "选择模型",
				"trigger.loading": "正在加载模型…",
				"trigger.aria": "选择模型，当前 {model}",
				"trigger.ariaEffort": "选择模型，当前 {model}，思考强度 {effort}",
				"menu.aria": "模型与思考强度",
				"menu.pinned": "置顶",
				"menu.frequent": "常用",
				"menu.all": "全部模型",
				"menu.effort": "思考强度",
				"menu.back": "返回模型列表",
				"search.placeholder": "搜索模型…",
				"search.clear": "清除搜索",
				"search.empty": "没有匹配的模型。",
				"empty.models": "暂无可用模型",
				"provider.account": "DeepSeek 账号",
				"empty.efforts": "当前模型未提供思考强度。",
				"status.loading": "正在刷新模型列表…",
				"error.action": "模型操作失败：{message}",
				"error.sessionInUse": "当前会话已被占用，可能是其他正在运行的 DSH 导致的（如其他 dsh web、桌面端），请退出其他正在运行的 DSH 后重试。",
				"action.reload": "重新加载",
				"effort.providerDefault": "Default",
				"pin.pin": "置顶 {model}",
				"pin.unpin": "取消置顶 {model}",
				"error.pin": "置顶操作失败，请重试。",
				"hint.perModel": "思考强度按模型分别记住：没在这里改过的模型，用它自己的默认档。"
			},
			en: {
				"trigger.fallback": "Select model",
				"trigger.loading": "Loading models…",
				"trigger.aria": "Select model, current {model}",
				"trigger.ariaEffort": "Select model, current {model}, reasoning effort {effort}",
				"menu.aria": "Model and reasoning effort",
				"menu.pinned": "Pinned",
				"menu.frequent": "Frequently used",
				"menu.all": "All models",
				"menu.effort": "Effort",
				"menu.back": "Back to models",
				"search.placeholder": "Search models…",
				"search.clear": "Clear search",
				"search.empty": "No matching models.",
				"empty.models": "No models available.",
				"provider.account": "DeepSeek Account",
				"empty.efforts": "This model exposes no reasoning effort.",
				"status.loading": "Refreshing model list…",
				"error.action": "Model operation failed: {message}",
				"error.sessionInUse": "This session is already in use, possibly by another running DSH instance. Quit the other instances and try again.",
				"action.reload": "Reload",
				"effort.providerDefault": "Default",
				"pin.pin": "Pin {model}",
				"pin.unpin": "Unpin {model}",
				"error.pin": "Could not update the pin. Try again.",
				"hint.perModel": "Reasoning effort is remembered per model; a model you have not changed here keeps its own default."
			}
		};

		/**
		 * Layout for the portaled card, in the shipped seat's own vocabulary so
		 * the replacement is indistinguishable at rest: a 28px chip in the tool
		 * row, the same caption tones, and the same menu material tokens.
		 */
		const CSS = `
.mqs-root{position:relative;min-width:0}
.mqs-trigger{anchor-name:var(--mqs-anchor);display:flex;align-items:center;gap:4px;min-width:0;max-width:360px;height:28px;padding:0 4px 0 8px;border:none;border-radius:var(--dsw-radius-sm);outline:none;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;font-weight:400;cursor:pointer;font-family:inherit}
.mqs-trigger:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}
@media (hover:hover){.mqs-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-trigger:focus-visible:not([data-selection-focus]){box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.mqs-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mqs-effort{flex-shrink:1000;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-caption)}
.mqs-icon{display:var(--dsh-composer-model-icon-display,none);flex:0 0 auto}
.mqs-label,.mqs-effort{display:var(--dsh-composer-model-text-display,block)}
.mqs-chevron{flex:0 0 auto;color:var(--dsw-alias-label-caption)}
.mqs-menu{box-sizing:border-box;position:fixed;position-anchor:var(--mqs-anchor);top:max(12px,var(--dsh-frame-overlay-top,12px));left:12px;right:anchor(right);bottom:calc(anchor(top) + 8px);align-self:safe end;justify-self:safe end;margin:0;z-index:1100;display:flex;flex-direction:column;width:fit-content;height:fit-content;min-width:min(260px,calc(100vw - 24px));max-width:min(420px,calc(100vw - 24px));max-height:min(380px,calc(100dvh - 96px));padding:4px;border-radius:var(--dsw-radius-lg);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-layer-1));backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);overflow:hidden;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}
.mqs-heading{padding:4px 8px 2px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-weight:500;letter-spacing:.02em}
.mqs-divider{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l1)}
.mqs-row{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:auto;min-width:100%;min-height:34px;padding:5px 7px;border:none;border-radius:var(--dsw-radius-md);outline:none;background:transparent;color:inherit;text-align:left;cursor:pointer;font-family:inherit}
.mqs-row:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}
@media (hover:hover){.mqs-row:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-row:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}
.mqs-row-wrap{display:flex;align-items:center;border-radius:var(--dsw-radius-md)}
.mqs-row-wrap>.mqs-row{flex:1 1 auto;min-width:0;width:auto;border-radius:var(--dsw-radius-md) 0 0 var(--dsw-radius-md)}
.mqs-row-wrap[data-active],.mqs-row-wrap:focus-within{background:var(--dsw-alias-interactive-bg-hover)}
@media (hover:hover){.mqs-row-wrap:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-pin{display:grid;place-items:center;flex:0 0 24px;width:24px;height:24px;margin:0 3px 0 0;padding:0;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font-family:inherit;cursor:pointer}
.mqs-pin svg{width:14px;height:14px}
.mqs-pin[data-pinned]{color:var(--dsw-alias-label-primary)}
.mqs-pin:focus-visible{outline:none;color:var(--dsw-alias-label-primary);box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
@media (hover:hover){.mqs-row-wrap:hover .mqs-pin:not([data-pinned]){color:var(--dsw-alias-label-secondary)}.mqs-row-wrap .mqs-pin:hover:not([data-pinned]){color:var(--dsw-alias-label-primary)}}
.mqs-row-copy{display:flex;flex:1;flex-direction:column;min-width:0}
.mqs-row-name{overflow:hidden;color:inherit;font-size:13px;line-height:18px;font-weight:400;text-overflow:ellipsis;white-space:nowrap}
.mqs-row-note{overflow:hidden;color:var(--dsw-alias-label-caption);font-size:11px;line-height:15px;text-overflow:ellipsis;white-space:nowrap}
.mqs-check{display:grid;place-items:center;flex:0 0 14px;color:var(--dsw-alias-label-primary)}
.mqs-check svg{width:14px;height:14px}
.mqs-cell{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:auto;min-width:100%;height:34px;padding:0 8px;border:none;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;cursor:pointer;text-align:left;outline:none;font-family:inherit}
.mqs-cell:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}
@media (hover:hover){.mqs-cell:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-cell-label{flex:0 0 auto;white-space:nowrap}
.mqs-cell-value{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;color:var(--dsw-alias-label-tertiary)}
.mqs-cell-chevron{flex:0 0 auto;width:12px;height:12px;color:var(--dsw-alias-menu-icon)}
.mqs-search-row{position:relative;flex:0 0 auto;margin:2px 0 3px}
.mqs-search{box-sizing:border-box;width:100%;padding:5px 30px 5px 7px;border:0 solid transparent;border-radius:var(--dsw-radius-md);outline:none;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:normal}
.mqs-search::placeholder{color:var(--dsw-alias-label-caption)}
.mqs-search:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}
.mqs-search-clear{position:absolute;top:50%;right:4px;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:none;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (hover:hover){.mqs-search-clear:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-groups{min-height:0;overflow-x:hidden;overflow-y:auto;flex:1 1 auto}
.mqs-status,.mqs-empty{padding:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.mqs-error{display:flex;align-items:flex-start;justify-content:space-between;gap:6px;margin:2px 0 3px;padding:6px 7px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);font-size:11px;line-height:16px}
.mqs-retry{flex:0 0 auto;padding:0;border:none;background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer}
.mqs-hint{padding:4px 8px 2px;color:var(--dsw-alias-label-caption);font-size:11px;line-height:15px}
.mqs-spinner{width:12px;height:12px;border-radius:50%;border:1.5px solid var(--dsw-alias-label-caption);border-top-color:transparent;animation:mqs-spin .7s linear infinite}
@keyframes mqs-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.mqs-spinner{animation-duration:2s}}
`;

		/** Account and official providers lead, as in the shipped pickers. */
		function orderProviders(groups) {
			const rank = (id) => (id === "deepseek-account" ? 0 : id === "deepseek-official" ? 1 : 2);
			return [...groups].sort((left, right) => rank(left.id) - rank(right.id));
		}

		/** Ranking key: provider and model ids are opaque and may contain slashes. */
		function keyOf(provider, model) {
			return `${provider}\u0000${model}`;
		}

		/** The empty ranking, used until the Host answers (or when it cannot). */
		const EMPTY_RANKING = { models: {} };

		/** Keep only the shaped records the Host sends. */
		function normalizeRanking(value) {
			const models = value?.models;
			if (models === null || typeof models !== "object" || Array.isArray(models)) return EMPTY_RANKING;
			const clean = {};
			for (const [key, record] of Object.entries(models)) {
				if (record === null || typeof record !== "object") continue;
				clean[key] = {
					n: Number.isFinite(record.n) && record.n > 0 ? record.n : 0,
					t: Number.isFinite(record.t) ? record.t : 0,
					...(typeof record.effort === "string" && record.effort !== "" ? { effort: record.effort } : {}),
					...(Number.isFinite(record.p) && record.p > 0 ? { p: record.p } : {})
				};
			}
			return { models: clean };
		}

		/**
		 * Read the ranking from the Host. The state lives there because this page's
		 * own web storage does not survive a restart, so a copy kept here would be
		 * empty on the next launch.
		 */
		async function readRanking() {
			try {
				const response = await fetch(STORE_KEY, { cache: "no-store" });
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return normalizeRanking(await response.json());
			} catch (error) {
				return null;
			}
		}

		/** Record one action on the Host and return the new ranking, or null. */
		async function writeRanking(body) {
			try {
				const response = await fetch(STORE_KEY, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(body)
				});
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return normalizeRanking(await response.json());
			} catch (error) {
				return null;
			}
		}

		/**
		 * The effort this model was explicitly given last time, or undefined when it
		 * never was or the model no longer advertises that level.
		 *
		 * Undefined is what makes the plain model switch behave exactly like the
		 * shipped picker: no effort is sent, so the Host applies the model's own
		 * default (the profile's `reasoning` for that provider) instead of one
		 * level inherited from whatever provider was selected before.
		 */
		function rememberedEffort(model, remembered) {
			const levels = model.reasoning?.efforts ?? [];
			if (typeof remembered !== "string") return undefined;
			return levels.some((level) => level.id === remembered) ? remembered : undefined;
		}

		/** The level a switch to `model` will actually end up at, for display. */
		function effectiveEffort(model, remembered) {
			return rememberedEffort(model, remembered) ?? model.reasoning?.defaultEffort;
		}

		/** When a model was pinned, or undefined while it is not pinned. */
		function pinnedAt(ranking, key) {
			const value = ranking.models[key]?.p;
			return Number.isFinite(value) && value > 0 ? value : undefined;
		}

		function effortName(model, id) {
			if (typeof id !== "string") return undefined;
			const level = (model?.reasoning?.efforts ?? []).find((entry) => entry.id === id);
			return level === undefined ? id : level.name;
		}

		function failureText(t, error) {
			if (error.code === "session/writer-held") return t("error.sessionInUse");
			return t("error.action", { message: `${error.code}: ${error.message}` });
		}

		/**
		 * Render the composer model seat.
		 * @param props - owner `locked`, the injected directory face, and `t`.
		 */
		function ModelQuickSelect(props) {
			const { locked, available, directory, load, select, t } = props;
			const state = React.useSyncExternalStore(
				React.useCallback((notify) => directory.subscribe(notify), [directory]),
				React.useCallback(() => directory.getSnapshot(), [directory])
			);

			const [open, setOpen] = React.useState(false);
			const [pane, setPane] = React.useState("root");
			const [query, setQuery] = React.useState("");
			const [activeIndex, setActiveIndex] = React.useState(0);
			const [error, setError] = React.useState(null);
			const [ranking, setRanking] = React.useState(EMPTY_RANKING);
			const [selectionFocus, setSelectionFocus] = React.useState(false);
			// CSS anchor positioning places the portaled card against the trigger, so
			// the card follows the composer through reflow and page zoom instead of
			// tracking rectangles in JavaScript.
			const anchorId = `--mqs-${React.useId().replace(/:/g, "")}`;
			const anchorStyle = { "--mqs-anchor": anchorId };

			const rootRef = React.useRef(null);
			const triggerRef = React.useRef(null);
			const menuRef = React.useRef(null);
			const searchRef = React.useRef(null);

			const groups = React.useMemo(() => orderProviders(state.groups), [state.groups]);
			const choices = React.useMemo(() => groups.flatMap((group) =>
				group.models.map((model) => ({ group, model, key: keyOf(group.id, model.id) }))), [groups]);

			const current = React.useMemo(() => {
				if (state.current === null) return undefined;
				return choices.find((entry) =>
					entry.group.id === state.current.provider && entry.model.id === state.current.model);
			}, [choices, state.current]);

			const currentEffort = state.current?.reasoningEffort
				?? current?.model.reasoning?.defaultEffort;
			const currentEffortLabel = current?.model.reasoning === undefined
				? state.retainedEffort
				: effortName(current?.model, currentEffort);
			const reasoningLevels = current?.model.reasoning?.efforts ?? [];
			const busy = state.pending !== null;

			/**
			 * The level a row should show. It is always that model's own level:
			 * the live one when the row is the selected model (the level may have
			 * been changed outside this menu), otherwise the level remembered for
			 * that model, otherwise its own default.
			 */
			const rowEffort = (entry) => {
				const selected = current !== undefined
					&& current.group.id === entry.group.id && current.model.id === entry.model.id;
				if (selected) return state.current?.reasoningEffort ?? entry.model.reasoning?.defaultEffort;
				return effectiveEffort(entry.model, ranking.models[entry.key]?.effort);
			};

			/** Pinned rows, in the order they were pinned. */
			const pinned = React.useMemo(() => choices
				.map((entry) => ({ entry, at: pinnedAt(ranking, entry.key) }))
				.filter((row) => row.at !== undefined)
				.sort((left, right) => left.at - right.at)
				.map((row) => row.entry), [choices, ranking]);

			/** Ranked 「常用」 rows: switch counts first, then the most recent switch. */
			const frequent = React.useMemo(() => {
				const ranked = choices
					.map((entry) => {
						const record = ranking.models[entry.key];
						return {
							entry,
							n: record !== undefined && typeof record.n === "number" ? record.n : 0,
							t: record !== undefined && typeof record.t === "number" ? record.t : 0
						};
					})
					.filter((row) => row.n > 0 || (current !== undefined && row.entry.key === current.key))
					.filter((row) => pinnedAt(ranking, row.entry.key) === undefined);
				ranked.sort((left, right) => (right.n - left.n) || (right.t - left.t));
				return ranked.slice(0, FREQUENT_ROWS).map((row) => row.entry);
			}, [choices, ranking, current]);

			const filtered = React.useMemo(() => {
				if (typeof primitives.rankByName !== "function") return groups;
				const trimmed = query.trim();
				return groups
					.map((group) => ({ ...group, models: primitives.rankByName(group.models, trimmed) }))
					.filter((group) => group.models.length > 0);
			}, [groups, query]);

			const flatVisible = React.useMemo(() => filtered.flatMap((group) =>
				group.models.map((model) => ({ group, model }))), [filtered]);

			/**
			 * Adopt the level this model is running at right now, so "what you are
			 * using" is also "what it is remembered as". Only an effort the session
			 * actually carries counts: a model left on the provider default keeps
			 * following that default and gets no record of its own.
			 */
			const adoptCurrentEffort = (value) => {
				const entry = current;
				const effort = state.current?.reasoningEffort;
				if (entry === undefined || typeof effort !== "string") return;
				if (typeof value.models[entry.key]?.effort === "string") return;
				void writeRanking({
					action: "effort",
					provider: entry.group.id,
					model: entry.model.id,
					effort
				}).then((next) => { if (next !== null) setRanking(next); });
			};

			/** The Host owns the ranking, so read it once on mount and again whenever the menu opens. */
			React.useEffect(() => {
				let live = true;
				void readRanking().then((value) => {
					if (!live || value === null) return;
					setRanking(value);
					adoptCurrentEffort(value);
				});
				return () => { live = false; };
			}, []);

			React.useEffect(() => {
				if (!open) return undefined;
				const onPointerDown = (event) => {
					if (rootRef.current?.contains(event.target) === true) return;
					if (menuRef.current?.contains(event.target) === true) return;
					setOpen(false);
					setPane("root");
				};
				document.addEventListener("mousedown", onPointerDown);
				return () => { document.removeEventListener("mousedown", onPointerDown); };
			}, [open]);

			if (!available) return null;

			const close = (restoreFocus) => {
				setOpen(false);
				setPane("root");
				setQuery("");
				setActiveIndex(0);
				if (restoreFocus) queueMicrotask(() => { triggerRef.current?.focus(); });
			};

			const show = () => {
				setSelectionFocus(false);
				setError(null);
				setPane("root");
				setQuery("");
				setActiveIndex(0);
				void readRanking().then((value) => {
					if (value === null) return;
					setRanking(value);
					adoptCurrentEffort(value);
				});
				setOpen(true);
				load();
			};

			const settle = (result) => {
				if (result === undefined) return;
				if (result.ok) {
					close(true);
					return;
				}
				setError(failureText(t, result.error));
			};

			const submit = (selection) => {
				setError(null);
				setSelectionFocus(true);
				triggerRef.current?.focus();
				void select(selection).then(settle);
			};

			const chooseModel = (entry) => {
				if (state.current !== null
					&& state.current.provider === entry.group.id && state.current.model === entry.model.id) {
					close(true);
					return;
				}
				void writeRanking({ action: "switch", provider: entry.group.id, model: entry.model.id })
					.then((value) => { if (value !== null) setRanking(value); });
				// A model is switched back to the level it was given last time; a model
				// that was never adjusted keeps its own default, exactly as the shipped
				// picker does.
				const effort = rememberedEffort(entry.model, ranking.models[entry.key]?.effort);
				submit({
					provider: entry.group.id,
					model: entry.model.id,
					...(effort === undefined ? {} : { reasoningEffort: effort })
				});
			};

			/** Pin or unpin one model without switching to it. */
			const togglePin = (entry) => {
				// A pin can move the row into another section, which removes the
				// focused node; the browser reports that as a blur with no related
				// target, and the menu would close. Hand focus back to the trigger
				// first, but leave it alone while the search box is being used.
				const active = document.activeElement;
				if (active === null || active === document.body
					|| (menuRef.current?.contains(active) === true && active !== searchRef.current)) {
					// Keep the menu's keys reachable from the trigger; a focused row
					// or pin loses its node when the row changes section.
					triggerRef.current?.focus();
				}
				const pinnedNow = pinnedAt(ranking, entry.key) !== undefined;
				void writeRanking({
					action: pinnedNow ? "unpin" : "pin",
					provider: entry.group.id,
					model: entry.model.id
				}).then((value) => {
					if (value !== null) {
						setRanking(value);
						return;
					}
					setError(t("error.pin"));
					void readRanking().then((next) => { if (next !== null) setRanking(next); });
				});
			};

			const chooseEffort = (effort) => {
				if (state.current === null) return;
				void writeRanking({
					action: "effort",
					provider: state.current.provider,
					model: state.current.model,
					effort: effort ?? null
				}).then((value) => { if (value !== null) setRanking(value); });
				if (currentEffort === effort) {
					close(true);
					return;
				}
				submit({
					provider: state.current.provider,
					model: state.current.model,
					...(effort === undefined ? {} : { reasoningEffort: effort })
				});
			};

			const moveFocus = (offset) => {
				// Pin buttons stay out of the arrow-key walk: it moves between
				// choices, and a pin is an action on the row beside it. Tab reaches
				// them like every other control in the menu.
				const rows = Array.from(menuRef.current?.querySelectorAll("button:not(:disabled):not(.mqs-pin)") ?? []);
				if (rows.length === 0) return;
				const active = document.activeElement;
				const from = active instanceof Element
					? (active.closest(".mqs-row-wrap")?.querySelector(".mqs-row") ?? active)
					: active;
				const at = rows.indexOf(from);
				const next = at === -1 ? (offset > 0 ? 0 : rows.length - 1) : (at + offset + rows.length) % rows.length;
				rows[next].focus();
			};

			const onKeyDown = (event) => {
				if (event.nativeEvent !== undefined && event.nativeEvent.isComposing) return;
				if (event.key === "Escape") {
					event.preventDefault();
					if (pane !== "root") {
						setPane("root");
						return;
					}
					close(true);
					return;
				}
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					const step = event.key === "ArrowDown" ? 1 : -1;
					if (pane === "root" && query !== "" && flatVisible.length > 0
						&& (event.target === searchRef.current || document.activeElement === searchRef.current)) {
						event.preventDefault();
						setActiveIndex((index) => (index + step + flatVisible.length) % flatVisible.length);
						return;
					}
					event.preventDefault();
					moveFocus(step);
					return;
				}
				if (event.key === "Enter" && event.target === searchRef.current && query !== "") {
					event.preventDefault();
					const hit = flatVisible[Math.min(activeIndex, flatVisible.length - 1)];
					if (hit !== undefined) chooseModel({ group: hit.group, model: hit.model, key: keyOf(hit.group.id, hit.model.id) });
				}
			};

			const providerName = (group) => (group.id === "deepseek-account" ? t("provider.account") : group.name);

			const modelRow = (entry, index, showProvider) => {
				const selected = state.current !== null
					&& state.current.provider === entry.group.id && state.current.model === entry.model.id;
				const pinnedNow = pinnedAt(ranking, entry.key) !== undefined;
				const level = effortName(entry.model, rowEffort(entry));
				const note = showProvider
					? (level === undefined ? providerName(entry.group) : `${providerName(entry.group)} · ${level}`)
					: undefined;
				const pinLabel = t(pinnedNow ? "pin.unpin" : "pin.pin", { model: entry.model.name });
				return h("div", {
					key: entry.key,
					className: "mqs-row-wrap",
					"data-active": index !== undefined && index === activeIndex && query !== "" ? "" : undefined
				},
					h("button", {
						type: "button",
						role: "menuitemradio",
						"aria-checked": selected,
						className: "mqs-row",
						title: entry.model.name,
						disabled: busy,
						onClick: () => { chooseModel(entry); }
					},
						// The check leads the row: it marks the model in use, while
						// the trailing pin is the action on that model. The empty slot
						// keeps every name on the same left edge.
						h("span", { className: "mqs-check" },
							busy && state.pending !== null && state.pending.provider === entry.group.id
								&& state.pending.model === entry.model.id
								? h("span", { className: "mqs-spinner" })
								: selected ? h(primitives.IconCheckOutlineRegular) : null
						),
						h("span", { className: "mqs-row-copy" },
							h("span", { className: "mqs-row-name" }, entry.model.name),
							note === undefined ? null : h("span", { className: "mqs-row-note" }, note)
						)
					),
					h("button", {
						type: "button",
						className: "mqs-pin",
						role: "menuitemcheckbox",
						"aria-label": pinLabel,
						"aria-checked": pinnedNow,
						title: pinLabel,
						"data-pinned": pinnedNow ? "" : undefined,
						onClick: () => { togglePin(entry); }
					}, pinnedNow ? h(primitives.IconPinFillRegular) : h(primitives.IconPinOutlineRegular))
				);
			};

			let rowIndex = 0;
			const errorStrip = error === null ? null : h("div", { className: "mqs-error", role: "alert" },
				h("span", null, error),
				h("button", { type: "button", className: "mqs-retry", onClick: () => { setError(null); load(); } }, t("action.reload"))
			);

			const effortHint = t("hint.perModel");

			const rootPane = [
				state.status === "loading" ? h("div", { key: "status", className: "mqs-status" }, t("status.loading")) : null,
				errorStrip,
				state.failures.map((failure) => h("div", { key: `failure-${failure.id}`, className: "mqs-error" },
					h("span", null, `${failure.id === "deepseek-account" ? t("provider.account") : failure.name}: ${failure.message}`),
					h("button", { type: "button", className: "mqs-retry", onClick: () => { load(); } }, t("action.reload"))
				)),
				h("div", { key: "search", className: "mqs-search-row" },
					h("input", {
						ref: searchRef,
						className: "mqs-search",
						type: "text",
						role: "searchbox",
						"aria-label": t("search.placeholder"),
						placeholder: t("search.placeholder"),
						value: query,
						disabled: busy,
						onChange: (event) => { setQuery(event.target.value); setActiveIndex(0); }
					}),
					query === "" ? null : h("button", {
						type: "button",
						className: "mqs-search-clear",
						"aria-label": t("search.clear"),
						onClick: () => { setQuery(""); setActiveIndex(0); searchRef.current?.focus(); }
					}, h(primitives.IconCloseFillRegular))
				),
				// Every row shares one scroll region: pinned, frequent and provider
				// groups scroll together, so a list of pins can never push the
				// effort row out of the card. The search field above stays put.
				h("div", { key: "list", className: "mqs-groups" },
					query === "" && pinned.length > 0 ? h("div", { key: "pinned" },
						h("div", { className: "mqs-heading" }, t("menu.pinned")),
						pinned.map((entry, index) => modelRow(entry, index, true))
					) : null,
					query === "" && pinned.length > 0 ? h("div", { key: "pinned-divider", className: "mqs-divider" }) : null,
					query === "" && frequent.length > 0 ? h("div", { key: "frequent" },
						h("div", { className: "mqs-heading" }, t("menu.frequent")),
						frequent.map((entry, index) => modelRow(entry, index, true))
					) : null,
					query === "" && frequent.length > 0 ? h("div", { key: "divider", className: "mqs-divider" }) : null,
					filtered.map((group) => h("div", { key: group.id },
						h("div", { className: "mqs-heading" }, providerName(group)),
						group.models.map((model) => {
							const index = rowIndex++;
							return modelRow({ group, model, key: keyOf(group.id, model.id) }, index, false);
						})
					)),
					state.status === "ready" && filtered.length === 0
						? h("div", { className: "mqs-empty", role: "status" },
							t(choices.length === 0 ? "empty.models" : "search.empty"))
						: null
				),
				current?.model.reasoning === undefined ? null : h("div", { key: "effort" },
					h("div", { className: "mqs-divider" }),
					h("button", {
						type: "button",
						className: "mqs-cell",
						role: "menuitem",
						disabled: busy || state.current === null,
						onClick: () => { setPane("effort"); setActiveIndex(0); }
					},
						h("span", { className: "mqs-cell-label" }, t("menu.effort")),
						h("span", { className: "mqs-cell-value" }, currentEffortLabel ?? ""),
						h(primitives.IconChevronRightOutlineRegular, { className: "mqs-cell-chevron" })
					)
				),
				h("div", { key: "hint", className: "mqs-hint" }, effortHint)
			];

			const effortPane = [
				h("div", { key: "back" },
					h("button", {
						type: "button",
						className: "mqs-cell",
						role: "menuitem",
						onClick: () => { setPane("root"); setActiveIndex(0); }
					},
						h(primitives.IconChevronRightOutlineRegular, { className: "mqs-cell-chevron", style: { transform: "rotate(180deg)" } }),
						h("span", { className: "mqs-cell-label" }, t("menu.all"))
					),
					h("div", { className: "mqs-divider" })
				),
				errorStrip,
				h("div", { key: "levels", className: "mqs-groups" },
					reasoningLevels.length === 0
						? h("div", { className: "mqs-empty" }, t("empty.efforts"))
						: reasoningLevels.map((level) => h("button", {
							key: `effort-${level.id}`,
							type: "button",
							role: "menuitemradio",
							"aria-checked": currentEffort === level.id,
							className: "mqs-row",
							disabled: busy,
							onClick: () => { chooseEffort(level.id); }
						},
							h("span", { className: "mqs-row-copy" },
								h("span", { className: "mqs-row-name" }, level.name)
							),
							h("span", { className: "mqs-check" }, currentEffort === level.id ? h(primitives.IconCheckOutlineRegular) : null)
						))
				)
			];

			const modelLabel = state.status === "loading" && current === undefined
				? t("trigger.loading")
				: current?.model.name ?? t("trigger.fallback");
			const triggerLabel = currentEffortLabel === undefined ? modelLabel : `${modelLabel} · ${currentEffortLabel}`;
			const triggerAria = current === undefined
				? t("trigger.aria", { model: modelLabel })
				: currentEffortLabel === undefined
					? t("trigger.aria", { model: modelLabel })
					: t("trigger.ariaEffort", { model: modelLabel, effort: currentEffortLabel });

			return h("div", {
				ref: rootRef,
				className: "mqs-root",
				onKeyDown,
				onBlur: (event) => {
					if (event.relatedTarget instanceof Node
						&& (rootRef.current?.contains(event.relatedTarget) === true
							|| menuRef.current?.contains(event.relatedTarget) === true)) return;
					if (open) close(false);
				}
			},
				h("style", { key: "css" }, CSS),
				h("button", {
					ref: triggerRef,
					type: "button",
					className: "mqs-trigger",
					"aria-label": triggerAria,
					"aria-haspopup": "menu",
					"aria-expanded": open,
					"aria-busy": busy,
					title: triggerLabel,
					"data-selection-focus": selectionFocus ? "" : undefined,
					style: anchorStyle,
					disabled: locked,
					onBlur: () => { setSelectionFocus(false); },
					onClick: () => { if (open) { close(true); } else { show(); } }
				},
					h(primitives.IconDataOutlineRegular, { className: "mqs-icon", size: 16 }),
					h("span", { className: "mqs-label" }, modelLabel),
					currentEffortLabel === undefined ? null : h("span", { className: "mqs-effort" }, currentEffortLabel),
					busy
						? h("span", { className: "mqs-spinner" })
						: h(primitives.IconChevronDownOutlineRegular, {
							className: "mqs-chevron",
							style: open ? { transform: "rotate(180deg)" } : undefined
						})
				),
				open ? createPortal(h("div", {
					ref: menuRef,
					className: "mqs-menu",
					role: "menu",
					"aria-label": t("menu.aria"),
					"aria-busy": busy || state.status === "loading",
					style: anchorStyle,
					onMouseDown: (event) => {
						// WebKit blurs a focused row before click unless mousedown keeps focus.
						if (event.target instanceof Element && event.target.closest("button") !== null) event.preventDefault();
					}
				}, pane === "root" ? rootPane : effortPane), document.body) : null
			);
		}

		/**
		 * Mount the replacement seat over the shared per-session model directory.
		 * @param ctx - the Client root context.
		 */
		function apply(ctx) {
			let translate = (key, params) => {
				const table = DICTS.zh;
				const template = table[key] ?? key;
				if (params === undefined) return template;
				return template.replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined ? whole : String(params[name])));
			};
			if (ctx.locale !== undefined && typeof ctx.locale.register === "function") {
				try {
					const dispose = ctx.locale.register(NS, DICTS);
					ctx.effect(() => dispose, `${NS}: locale`);
					translate = ctx.locale.bind(NS);
				} catch (error) {
					// Without the locale service the built-in table still renders.
				}
			}
			const t = (key, params) => translate(key, params);

			ctx.inject(["slots", "modelDirectories", "sessions"], (scope) => {
				const directories = scope.modelDirectories;
				const sessions = scope.sessions;
				scope.slots.inject("conversation.input.model", () => scope.slots.register({
					name: "conversation.input.model",
					// A single slot refuses a second registration at the same priority;
					// the shipped seat sits at 0 and the lowest priority renders.
					priority: -1,
					locale: NS,
					inject: (sessionId) => {
						const directory = directories.directoryFor(sessionId);
						const available = sessions.subagentAddress(sessionId) === undefined;
						return {
							available,
							directory: directory.store,
							load: () => {
								if (!available) return;
								directory.load().catch(() => {
									// The shared catalogue store carries the error for the menu to show.
								});
							},
							select: (selection) => (available ? directory.select(selection) : Promise.resolve(undefined))
						};
					}
				}, ModelQuickSelect));
			});
		}

		return {
			inject: ["slots", "locale"],
			apply
		};
	}
});
