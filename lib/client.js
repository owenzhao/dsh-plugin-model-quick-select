/**
 * Browser half of @owenzhao_is_here/dsh-model-quick-select.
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
 *   3. Every model row carries a pin button, and a pin is a MODEL AND A LEVEL,
 *      not a flag on the model: it captures the effort the row showed when it
 *      was pinned. Pinned rows sit above 「常用」 in the order they were pinned
 *      and keep the level they were pinned at, so changing the current
 *      selection's effort afterwards leaves the pin alone, and one model can be
 *      pinned once per level (Max and High side by side). Clicking a pinned row
 *      selects that model at that level. Pins live in the same Host state file,
 *      so they outlive a restart exactly like the ranking does.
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
	id: "@owenzhao_is_here/dsh-model-quick-select",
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

		/**
		 * DeepSeek's official peak/off-peak pricing, in Beijing wall time:
		 * Monday–Friday 9:00–12:00 and 14:00–18:00 are peak, except Chinese
		 * public holidays; everything else, weekends and holidays all day
		 * included, is off-peak at half the peak price.
		 * Source: https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
		 */
		const DEEPSEEK_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
		const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
		/**
		 * Days off under the State Council's holiday arrangements, written as
		 * Beijing dates. A whole 放假 period counts, not only the statutory
		 * days themselves; a make-up working weekend stays off-peak because
		 * every weekend is. These are the 2026 and 2027 arrangements.
		 * 2026: 国办发明电〔2025〕7号
		 *   https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm
		 * 2027: 国办发明电〔2026〕10号
		 *   https://www.gov.cn/zhengce/content/202611/content_7085101.htm
		 * Update the table when the State Council announces the next year's
		 * arrangement, normally in November.
		 */
		const DEEPSEEK_HOLIDAYS = new Set([
			// 2026 元旦、春节、清明、劳动节、端午、中秋、国庆
			"2026-01-01", "2026-01-02", "2026-01-03",
			"2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19",
			"2026-02-20", "2026-02-21", "2026-02-22", "2026-02-23",
			"2026-04-04", "2026-04-05", "2026-04-06",
			"2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05",
			"2026-06-19", "2026-06-20", "2026-06-21",
			"2026-09-25", "2026-09-26", "2026-09-27",
			"2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05",
			"2026-10-06", "2026-10-07",
			// 2027 元旦、春节、清明、劳动节、端午、中秋、国庆
			"2027-01-01", "2027-01-02", "2027-01-03",
			"2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09",
			"2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13",
			"2027-04-03", "2027-04-04", "2027-04-05",
			"2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-05",
			"2027-06-09", "2027-09-15",
			"2027-10-01", "2027-10-02", "2027-10-03", "2027-10-04", "2027-10-05",
			"2027-10-06", "2027-10-07"
		]);

		/**
		 * Whether this instant is in DeepSeek's half-price off-peak window.
		 * Read the wall clock through UTC+8 so the viewer's own time zone
		 * cannot change the answer.
		 * @param now - epoch milliseconds.
		 */
		function isDeepSeekHalfPrice(now) {
			const beijing = new Date(now + BEIJING_OFFSET_MS);
			const weekday = beijing.getUTCDay();
			if (weekday === 0 || weekday === 6) return true;
			if (DEEPSEEK_HOLIDAYS.has(beijing.toISOString().slice(0, 10))) return true;
			const minute = beijing.getUTCHours() * 60 + beijing.getUTCMinutes();
			return !DEEPSEEK_PEAK_WINDOWS.some(([start, end]) => minute >= start && minute < end);
		}

		/**
		 * DeepSeek's own routes are the only ones that bill at the official
		 * price table. A third-party gateway serving a model with "DeepSeek"
		 * in its name has its own prices, so it stays uncolored.
		 */
		function isDeepSeekOfficialProvider(id) {
			return id === "deepseek-account" || id === "deepseek-official";
		}

		/** Price periods change only on whole Beijing hours. */
		const PRICE_CHECK_MS = 60 * 60 * 1000;

		/**
		 * Milliseconds until the next whole hour. Beijing is UTC+8, so its
		 * hourly boundaries line up with epoch-hour boundaries.
		 * @param now - epoch milliseconds.
		 */
		function nextPriceCheckDelay(now) {
			return PRICE_CHECK_MS - (now % PRICE_CHECK_MS);
		}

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
				"pin.pin.at": "置顶 {model}（{level}）",
				"pin.unpin": "取消置顶 {model}",
				"pin.unpin.at": "取消置顶 {model}（{level}）",
				"error.pin": "置顶操作失败，请重试。",
				"hint.perModel": "置顶记的是「模型 + 置顶时的强度」，同一个模型可以在不同强度各置顶一次。",
				"price.half": "空闲时段（半价）",
				"price.peak": "高峰时段（原价）",
				"trigger.team": "Team",
				"team.title": "智能体团队协作",
				"team.label": "开启智能体团队协作",
				"team.on": "开启",
				"team.off": "关闭",
				"team.description": "通过共享任务板协调多个智能体的分工与进度，复杂任务表现更佳，token 开销也相应更高。",
				"team.failed": "无法确认智能体团队协作设置已保存，请重试：{message}",
				"team.defaultFailed": "本次会话已切换，无法确认新会话的默认值是否已保存",
				"team.unavailable": "智能体团队协作服务尚未就绪",
				"team.disable.title": "确认关闭智能体团队协作？",
				"team.disable.description": "对话过程中关闭智能体团队协作，将停止共享任务工具和团队协调指令。",
				"team.disable.warning": "关闭后可能影响缓存复用、增加后续 token 用量与开销，并影响当前任务的协作效果。",
				"team.disable.cancel": "取消",
				"team.disable.confirm": "确认关闭",
				"team.disable.close": "关闭"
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
				"pin.pin.at": "Pin {model} ({level})",
				"pin.unpin": "Unpin {model}",
				"pin.unpin.at": "Unpin {model} ({level})",
				"error.pin": "Could not update the pin. Try again.",
				"hint.perModel": "A pin keeps the model and the effort it had; the same model can be pinned once per level.",
				"price.half": "Off-peak (half price)",
				"price.peak": "Peak (full price)",
				"trigger.team": "Team",
				"team.title": "Agent teamwork",
				"team.label": "Enable agent teamwork",
				"team.on": "On",
				"team.off": "Off",
				"team.description": "Coordinate work and progress across agents with a shared task board for better results on complex tasks, with correspondingly higher token costs.",
				"team.failed": "Could not confirm the agent teamwork setting was saved. Try again: {message}",
				"team.defaultFailed": "Team mode changed for this session. Could not confirm the default was saved for new sessions.",
				"team.unavailable": "Agent teamwork is not ready yet",
				"team.disable.title": "Disable agent teamwork?",
				"team.disable.description": "Disabling agent teamwork during a conversation stops the use of shared task tools and team coordination instructions.",
				"team.disable.warning": "Disabling it may affect cache reuse, increase subsequent token usage and costs, and affect collaboration on the current task.",
				"team.disable.cancel": "Cancel",
				"team.disable.confirm": "Disable",
				"team.disable.close": "Close"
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
.mqs-trigger[data-price="half"]{color:var(--dsw-alias-state-success-primary);color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 60%,var(--dsw-alias-label-primary))}
.mqs-trigger[data-price="peak"]{color:var(--dsw-alias-state-error-primary);color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 80%,var(--dsw-alias-label-primary))}
.mqs-trigger[data-price] .mqs-effort,.mqs-trigger[data-price] .mqs-chevron{color:inherit}
.mqs-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mqs-effort{flex-shrink:1000;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-caption)}
.mqs-icon{display:var(--dsh-composer-model-icon-display,none);flex:0 0 auto;line-height:0}
.mqs-label,.mqs-effort{display:var(--dsh-composer-model-text-display,block)}
.mqs-chevron{flex:0 0 auto;color:var(--dsw-alias-label-caption)}
.mqs-trigger[data-team]{display:grid;grid-auto-flow:column;color:var(--dsw-alias-label-secondary)}
.mqs-trigger[data-team]:disabled{color:var(--dsw-alias-label-dimmed)}
.mqs-team-icon{display:var(--dsh-composer-model-text-display,contents);flex:0 0 auto;line-height:0}
.mqs-trigger[data-team]:not(:disabled) :is(.mqs-icon,.mqs-team-icon,.mqs-effort,.mqs-chevron){color:var(--dsw-alias-button-info-fill)}
.mqs-badged-name{display:inline-flex;align-items:center;max-width:100%;gap:4px;vertical-align:baseline;white-space:nowrap}
.mqs-badged-name-text{min-width:0;overflow:hidden;text-overflow:ellipsis}
.mqs-badge{flex:none}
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
.mqs-row-note{overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:15px;text-overflow:ellipsis;white-space:nowrap}
.mqs-check{display:grid;place-items:center;flex:0 0 14px;color:var(--dsw-alias-label-primary)}
.mqs-sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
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
.mqs-row[data-price="half"] .mqs-row-name,.mqs-row[data-price="half"] .mqs-row-note,.mqs-row[data-price="half"] .mqs-check{color:var(--dsw-alias-state-success-primary);color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 60%,var(--dsw-alias-label-primary))}
.mqs-row[data-price="peak"] .mqs-row-name,.mqs-row[data-price="peak"] .mqs-row-note,.mqs-row[data-price="peak"] .mqs-check{color:var(--dsw-alias-state-error-primary);color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 80%,var(--dsw-alias-label-primary))}
.mqs-spinner{width:12px;height:12px;border-radius:50%;border:1.5px solid var(--dsw-alias-label-caption);border-top-color:transparent;animation:mqs-spin .7s linear infinite}
@keyframes mqs-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.mqs-spinner{animation-duration:2s}}
.mqs-menu-team{width:min(240px,calc(100vw - 24px));min-width:0;max-width:min(240px,calc(100vw - 24px));max-height:min(360px,calc(100dvh - 96px))}
.mqs-team-pane{display:flex;flex-direction:column;min-width:0}
.mqs-team-row{position:relative;display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:34px;padding:0 8px;border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.mqs-team-label{min-width:0;overflow-wrap:anywhere}
.mqs-team-toggle{position:static;flex:none}
.mqs-team-toggle::after{content:"";position:absolute;inset:0;border-radius:var(--dsw-radius-md)}
@media (hover:hover){.mqs-team-row:has(.mqs-team-toggle:not(:disabled)):hover{background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-team-description{margin:0;padding:4px 8px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.mqs-team-summary{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:auto;min-width:100%;height:34px;padding:0 8px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px;font-weight:400;text-align:start;cursor:pointer;outline:none}
.mqs-team-summary:disabled{opacity:.5;cursor:default}
.mqs-team-summary:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover)}
@media (hover:hover){.mqs-team-summary:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover)}}
.mqs-team-summary-label{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.mqs-team-state,.mqs-team-chevron{flex:none;color:var(--dsw-alias-label-tertiary)}
.mqs-team-chevron{width:12px;height:12px}
.mqs-dialog{width:min(440px,100%);max-height:100%}
.mqs-dialog-content{min-height:0;overflow-y:auto;overscroll-behavior:contain}
.mqs-dialog-copy{min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:22px}
.mqs-dialog-copy p{margin:0}
.mqs-dialog-copy p:not(:first-child){margin-top:12px}
.mqs-dialog-error{color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}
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

		/**
		 * One pin's identity. A pin is a model PLUS the level it was pinned at, so
		 * the same model at another level is another pin.
		 */
		function pinId(provider, model, effort) {
			return `${provider}\u0000${model}\u0000${effort ?? ""}`;
		}

		/** The empty ranking, used until the Host answers (or when it cannot). */
		const EMPTY_RANKING = { models: {}, pins: [] };

		/** Keep only the shaped records the Host sends. */
		function normalizeRanking(value) {
			const models = value?.models;
			const clean = {};
			const pins = [];
			if (models !== null && typeof models === "object" && !Array.isArray(models)) {
				for (const [key, record] of Object.entries(models)) {
					if (record === null || typeof record !== "object") continue;
					const effort = typeof record.effort === "string" && record.effort !== "" ? record.effort : undefined;
					clean[key] = {
						n: Number.isFinite(record.n) && record.n > 0 ? record.n : 0,
						t: Number.isFinite(record.t) ? record.t : 0,
						...(effort === undefined ? {} : { effort })
					};
					// A Host that still answers with the old per-model pin flag is
					// read as a pin at the level that record carries, so this menu
					// keeps working until the Host half is restarted.
					const separator = key.indexOf("\u0000");
					if (separator > 0 && Number.isFinite(record.p) && record.p > 0) {
						pins.push({
							provider: key.slice(0, separator),
							model: key.slice(separator + 1),
							...(effort === undefined ? {} : { effort }),
							at: record.p
						});
					}
				}
			}
			if (Array.isArray(value?.pins)) {
				for (const pin of value.pins) {
					if (pin === null || typeof pin !== "object") continue;
					if (typeof pin.provider !== "string" || pin.provider === "") continue;
					if (typeof pin.model !== "string" || pin.model === "") continue;
					const effort = typeof pin.effort === "string" && pin.effort !== "" ? pin.effort : undefined;
					const id = pinId(pin.provider, pin.model, effort);
					if (pins.some((other) => pinId(other.provider, other.model, other.effort) === id)) continue;
					pins.push({
						provider: pin.provider,
						model: pin.model,
						...(effort === undefined ? {} : { effort }),
						at: Number.isFinite(pin.at) ? pin.at : 0
					});
				}
			}
			pins.sort((left, right) => left.at - right.at);
			return { models: clean, pins };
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

		/** The pin for exactly this model and level, if there is one. */
		function findPin(ranking, provider, model, effort) {
			const id = pinId(provider, model, effort);
			return ranking.pins.find((pin) => pinId(pin.provider, pin.model, pin.effort) === id);
		}

		/** Whether this model is pinned at any level at all. */
		function pinnedModel(ranking, provider, model) {
			return ranking.pins.some((pin) => pin.provider === provider && pin.model === model);
		}

		/** The level a pinned row stands for, as the model advertises it today. */
		function pinnedEffort(model, pin) {
			if (model.reasoning === undefined) return undefined;
			return rememberedEffort(model, pin.effort) ?? model.reasoning.defaultEffort;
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

		/** Without the locale service, prefer Chinese copy for a provider-authored badge. */
		function fallbackResolveText(text) {
			if (typeof text === "string") return text;
			if (text === null || typeof text !== "object") return text === undefined || text === null ? "" : String(text);
			if (typeof text.zh === "string") return text.zh;
			if (typeof text.en === "string") return text.en;
			return Object.values(text).find((value) => typeof value === "string") ?? "";
		}

		/** Standard runtime hooks are absent on older DSH versions; keep a stable no-op. */
		const NO_RUNTIME_HOOK = () => undefined;

		/**
		 * Render the composer model seat.
		 * @param props - owner `locked`, standard runtime hooks, the injected directory face, and `t`.
		 */
		function ModelQuickSelect(props) {
			const { locked, available, directory, load, select, t, resolveText } = props;
			const useProjection = typeof props.useProjection === "function" ? props.useProjection : NO_RUNTIME_HOOK;
			const useSession = typeof props.useSession === "function" ? props.useSession : NO_RUNTIME_HOOK;
			const useSessions = typeof props.useSessions === "function" ? props.useSessions : NO_RUNTIME_HOOK;
			const teamMode = useProjection("agentTeam");
			const modelSelection = useProjection("modelSelection");
			const addressedChild = useSession((snapshot) => snapshot.subagent !== null);
			const listedChild = useSessions((sessions) => sessions.byId?.[props.sessionId]?.origin === "subagent");
			const teamRoot = !addressedChild && !listedChild;
			const teamEnabled = teamMode?.enabled === true;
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
			const [priceNow, setPriceNow] = React.useState(() => Date.now());
			const [teamPending, setTeamPending] = React.useState(false);
			const [toast, setToast] = React.useState(null);
			const [disableRequest, setDisableRequest] = React.useState(null);
			// CSS anchor positioning places the portaled card against the trigger, so
			// the card follows the composer through reflow and page zoom instead of
			// tracking rectangles in JavaScript.
			const anchorId = `--mqs-${React.useId().replace(/:/g, "")}`;
			const anchorStyle = { "--mqs-anchor": anchorId };
			const teamDescriptionId = `mqs-team-${React.useId().replace(/:/g, "")}`;

			const rootRef = React.useRef(null);
			const triggerRef = React.useRef(null);
			const menuRef = React.useRef(null);
			const searchRef = React.useRef(null);
			const paneFocusRef = React.useRef(null);
			const toastSeq = React.useRef(0);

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
			const halfPrice = isDeepSeekHalfPrice(priceNow);
			const waiting = current === undefined && state.status === "loading";
			const showTeam = teamEnabled && !waiting;
			const teamPaneVisible = teamRoot && teamMode !== undefined;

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

			/**
			 * Pinned rows, in the order they were pinned. A row is one pin, so the
			 * same model shows up once per level it was pinned at; a pin whose
			 * model the catalogue no longer lists is simply not drawn.
			 */
			const pinned = React.useMemo(() => {
				const rows = [];
				for (const pin of ranking.pins) {
					const entry = choices.find((candidate) =>
						candidate.group.id === pin.provider && candidate.model.id === pin.model);
					if (entry !== undefined) rows.push({ entry, pin });
				}
				return rows;
			}, [choices, ranking]);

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
					.filter((row) => !pinnedModel(ranking, row.entry.group.id, row.entry.model.id));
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

			// Backing out of the Team pane hands the keyboard to the cell that opened it.
			React.useEffect(() => {
				if (!open || pane !== "root" || paneFocusRef.current !== "team") return;
				paneFocusRef.current = null;
				menuRef.current?.querySelector('[data-model-menu-pane="agent-team"]')?.focus();
			}, [open, pane]);

			// The current-model trigger is on screen while the menu is closed
			// too. Price periods change only on whole hours, so check once at the
			// next whole hour and let the timer sleep in between.
			React.useEffect(() => {
				let timer;
				const tick = () => {
					const now = Date.now();
					setPriceNow(now);
					timer = setTimeout(tick, nextPriceCheckDelay(now));
				};
				tick();
				return () => { clearTimeout(timer); };
			}, []);

			if (!available) return null;

			const close = (restoreFocus) => {
				paneFocusRef.current = null;
				setOpen(false);
				setPane("root");
				setQuery("");
				setActiveIndex(0);
				if (restoreFocus) queueMicrotask(() => { triggerRef.current?.focus(); });
			};

			const openTeamPane = () => {
				paneFocusRef.current = "team";
				setPane("team");
			};

			const reportFailure = (message) => {
				toastSeq.current += 1;
				setToast({ key: toastSeq.current, text: message });
			};

			const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

			const selectTeamMode = (enabled) => {
				if (!enabled && modelSelection !== undefined && modelSelection.lastUsed !== null) {
					// Like the shipped seat, dismiss the menu synchronously and hand
					// focus to the trigger; the modal then autofocuses Cancel.
					close(false);
					triggerRef.current?.focus();
					setDisableRequest({ sessionId: props.sessionId });
					return;
				}
				setTeamPending(true);
				void Promise.resolve().then(() => props.selectTeamMode(enabled)).then((warning) => {
					if (warning !== null) reportFailure(warning);
				}, (failure) => {
					reportFailure(t("team.failed", { message: errorMessage(failure) }));
				}).finally(() => { setTeamPending(false); });
			};

			const cancelDisable = () => {
				if (disableRequest?.saving === true) return;
				setDisableRequest(null);
			};

			const confirmDisable = () => {
				if (disableRequest === null || disableRequest.saving === true) return;
				const sessionId = disableRequest.sessionId;
				setDisableRequest((currentRequest) => currentRequest === null ? null : { ...currentRequest, saving: true, error: null });
				void Promise.resolve().then(() => props.selectTeamMode(false)).then((warning) => {
					setDisableRequest((currentRequest) => currentRequest?.sessionId === sessionId ? null : currentRequest);
					if (warning !== null) reportFailure(warning);
				}, (failure) => {
					setDisableRequest((currentRequest) => currentRequest?.sessionId === sessionId
						? { ...currentRequest, saving: false, error: errorMessage(failure) }
						: currentRequest);
				});
			};

			const show = () => {
				setSelectionFocus(false);
				setError(null);
				setPane("root");
				setQuery("");
				setActiveIndex(0);
				setPriceNow(Date.now());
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

			/**
			 * Select one pinned row: that model at the level the pin stands for.
			 *
			 * The switch also makes that level the model's remembered one — what you
			 * last chose is what a later plain switch to the model comes back at —
			 * but other pins of the same model keep the levels they were pinned at.
			 */
			const choosePinned = (entry, level) => {
				if (state.current !== null && state.current.provider === entry.group.id
					&& state.current.model === entry.model.id && currentEffort === level) {
					close(true);
					return;
				}
				void writeRanking({
					action: "switch",
					provider: entry.group.id,
					model: entry.model.id,
					...(level === undefined ? {} : { effort: level })
				}).then((value) => { if (value !== null) setRanking(value); });
				submit({
					provider: entry.group.id,
					model: entry.model.id,
					...(level === undefined ? {} : { reasoningEffort: level })
				});
			};

			/**
			 * Pin or unpin one model at one level, without switching to it.
			 * @param entry - the model.
			 * @param level - the level the pin stands for; a row whose row-level
			 * pin is already there unpins that pin instead.
			 */
			const togglePin = (entry, level) => {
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
				const pinnedNow = findPin(ranking, entry.group.id, entry.model.id, level) !== undefined;
				void writeRanking({
					action: pinnedNow ? "unpin" : "pin",
					provider: entry.group.id,
					model: entry.model.id,
					...(level === undefined ? {} : { effort: level })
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
						if (pane === "team") paneFocusRef.current = "team";
						setPane("root");
						return;
					}
					close(true);
					return;
				}
				// Official detail panes leave to the trigger on Tab instead of
				// trapping focus in the portaled card.
				if (event.key === "Tab" && pane === "team") {
					event.preventDefault();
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

			/**
			 * A model name with the provider-authored badge the catalog attaches to it.
			 * The trigger leads with the badge; menus and rows put it after the name.
			 */
			const renderModelName = (group, model, placement) => {
				const badge = model.badge;
				let content = model.name;
				if (badge !== undefined && typeof primitives.Tag === "function") {
					const resolve = typeof resolveText === "function" ? resolveText : fallbackResolveText;
					let label = "";
					try { label = resolve(badge.text); } catch (error) { label = fallbackResolveText(badge.text); }
					const tag = () => h(primitives.Tag, { className: "mqs-badge", tone: badge.tone }, label);
					content = h("span", { className: "mqs-badged-name" },
						placement === "trigger" ? h(React.Fragment, null, tag(), " ") : null,
						h("span", { className: "mqs-badged-name-text" }, model.name),
						placement === "trigger" ? null : h(React.Fragment, null, " ", tag())
					);
				}
				return h("span", { "data-provider-id": group.id, "data-model-id": model.id }, content);
			};

			/**
			 * One row of the menu.
			 * @param entry - the model.
			 * @param index - its position for the search highlight.
			 * @param showProvider - whether the note names the provider.
			 * @param pin - the pin this row stands for, when it is a pinned row.
			 * A pinned row shows the level it was pinned at and is checked only
			 * while the selection sits exactly on that level; an ordinary row
			 * shows the model's own current level, and its pin button pins or
			 * unpins exactly that level.
			 */
			const modelRow = (entry, index, showProvider, pin) => {
				const selected = state.current !== null
					&& state.current.provider === entry.group.id && state.current.model === entry.model.id;
				const level = pin === undefined ? rowEffort(entry) : pinnedEffort(entry.model, pin);
				const levelName = effortName(entry.model, level);
				const active = selected && (pin === undefined || level === currentEffort);
				const pinnedNow = pin !== undefined
					|| findPin(ranking, entry.group.id, entry.model.id, level) !== undefined;
				const note = showProvider
					? (levelName === undefined ? providerName(entry.group) : `${providerName(entry.group)} · ${levelName}`)
					: undefined;
				const officialPrice = isDeepSeekOfficialProvider(entry.group.id);
				const priceLabel = officialPrice
					? t(halfPrice ? "price.half" : "price.peak")
					: undefined;
				const pinLabel = levelName === undefined
					? t(pinnedNow ? "pin.unpin" : "pin.pin", { model: entry.model.name })
					: t(pinnedNow ? "pin.unpin.at" : "pin.pin.at", { model: entry.model.name, level: levelName });
				// A pinned row toggles its stored level, even when that level is no
				// longer advertised and the row has fallen back to the default: the
				// pin that has to go is the one that was made, not the fallback.
				const pinLevel = pin === undefined ? level : pin.effort;
				return h("div", {
					key: pin === undefined ? entry.key : pinId(pin.provider, pin.model, pin.effort),
					className: "mqs-row-wrap",
					"data-active": index !== undefined && index === activeIndex && query !== "" ? "" : undefined
				},
					h("button", {
						type: "button",
						role: "menuitemradio",
						"aria-checked": active,
						className: "mqs-row",
						"data-price": officialPrice ? (halfPrice ? "half" : "peak") : undefined,
						title: officialPrice ? `${entry.model.name} · ${priceLabel}` : entry.model.name,
						disabled: busy,
						onClick: () => {
							if (pin === undefined) chooseModel(entry);
							else choosePinned(entry, level);
						}
					},
						// The check leads the row: it marks the model in use, while
						// the trailing pin is the action on that model. The empty slot
						// keeps every name on the same left edge.
						h("span", { className: "mqs-check" },
							busy && state.pending !== null && state.pending.provider === entry.group.id
								&& state.pending.model === entry.model.id
								? h("span", { className: "mqs-spinner" })
								: active ? h(primitives.IconCheckOutlineRegular) : null
						),
						h("span", { className: "mqs-row-copy" },
							h("span", { className: "mqs-row-name" }, renderModelName(entry.group, entry.model, "menu")),
							note === undefined ? null : h("span", { className: "mqs-row-note" }, note),
							priceLabel === undefined ? null
								: h("span", { className: "mqs-sr-only" }, ` ${priceLabel}`)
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
						onClick: () => { togglePin(entry, pinLevel); }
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
						pinned.map((row, index) => modelRow(row.entry, index, true, row.pin))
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
						onClick: () => { paneFocusRef.current = null; setPane("effort"); setActiveIndex(0); }
					},
						h("span", { className: "mqs-cell-label" }, t("menu.effort")),
						h("span", { className: "mqs-cell-value" }, currentEffortLabel ?? ""),
						h(primitives.IconChevronRightOutlineRegular, { className: "mqs-cell-chevron" })
					)
				),
				teamPaneVisible ? h("button", {
					key: "team",
					type: "button",
					role: "menuitem",
					className: "mqs-team-summary",
					"data-model-menu-pane": "agent-team",
					"data-team-state": teamEnabled ? "on" : "off",
					disabled: locked || busy,
					onClick: openTeamPane
				},
					h("span", { className: "mqs-team-summary-label" }, t("team.title")),
					h("span", { className: "mqs-team-state" }, t(teamEnabled ? "team.on" : "team.off")),
					h(primitives.IconChevronRightOutlineRegular, { className: "mqs-team-chevron", "aria-hidden": true })
				) : null,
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

			const teamPane = [
				h("div", { key: "team-pane", className: "mqs-team-pane" },
					h("div", { className: "mqs-team-row" },
						h("span", { className: "mqs-team-label" }, t("team.label")),
						h(primitives.Switch, {
							className: "mqs-team-toggle",
							checked: teamEnabled,
							disabled: locked || busy || teamPending || modelSelection === undefined,
							label: t("team.label"),
							onChange: selectTeamMode,
							autoFocus: true,
							describedBy: teamDescriptionId
						})
					),
					h("p", { id: teamDescriptionId, className: "mqs-team-description" }, t("team.description"))
				)
			];

			const modelLabel = waiting ? t("trigger.loading") : current?.model.name ?? t("trigger.fallback");
			const triggerLabel = currentEffortLabel === undefined ? modelLabel : `${modelLabel} · ${currentEffortLabel}`;
			const triggerDescription = showTeam ? `${triggerLabel} · ${t("trigger.team")}` : triggerLabel;
			let triggerAria;
			if (waiting) triggerAria = modelLabel;
			else if (current === undefined) triggerAria = showTeam ? triggerDescription : t("trigger.aria", { model: modelLabel });
			else if (showTeam || currentEffortLabel === undefined) triggerAria = t("trigger.aria", { model: triggerDescription });
			else triggerAria = t("trigger.ariaEffort", { model: modelLabel, effort: currentEffortLabel });
			const triggerPrice = current !== undefined && isDeepSeekOfficialProvider(current.group.id)
				? t(halfPrice ? "price.half" : "price.peak")
				: undefined;
			const triggerAriaWithPrice = triggerPrice === undefined
				? triggerAria
				: `${triggerAria} · ${triggerPrice}`;
			const triggerTitle = triggerPrice === undefined ? triggerDescription : `${triggerDescription} · ${triggerPrice}`;
			const activePane = pane === "team" && teamPaneVisible ? "team" : pane === "effort" ? "effort" : "root";
			const activePaneContent = activePane === "team" ? teamPane : activePane === "effort" ? effortPane : rootPane;
			const modal = disableRequest === null ? null : h(primitives.Modal, {
				key: "disable-team",
				open: true,
				tone: "warning",
				title: t("team.disable.title"),
				closeLabel: t("team.disable.close"),
				onClose: cancelDisable,
				className: "mqs-dialog",
				contentClassName: "mqs-dialog-content",
				footer: [
					h(primitives.Button, {
						key: "cancel",
						variant: "outline",
						disabled: disableRequest.saving === true,
						"data-modal-autofocus": true,
						onClick: cancelDisable
					}, t("team.disable.cancel")),
					h(primitives.Button, {
						key: "confirm",
						variant: "primary",
						disabled: disableRequest.saving === true,
						onClick: confirmDisable
					}, t("team.disable.confirm"))
				]
			},
				h("div", { className: "mqs-dialog-copy" },
					h("p", null, t("team.disable.description")),
					h("p", null, t("team.disable.warning"))
				),
				disableRequest.error === null || disableRequest.error === undefined ? null
					: h("p", { role: "alert", className: "mqs-dialog-error" },
						t("team.failed", { message: disableRequest.error }))
			);
			const toastNode = toast === null ? null : h(primitives.Toast, {
				key: toast.key,
				text: toast.text,
				icon: h(primitives.IconWarningOutlineRegular),
				anchor: rootRef.current?.closest("[data-composer-card]") ?? null,
				onDone: () => { setToast((currentToast) => currentToast?.key === toast.key ? null : currentToast); }
			});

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
					"aria-label": triggerAriaWithPrice,
					"aria-haspopup": "menu",
					"aria-expanded": open,
					"aria-busy": busy,
					title: triggerTitle,
					"data-price": triggerPrice === undefined ? undefined : (halfPrice ? "half" : "peak"),
					"data-team": showTeam ? "" : undefined,
					"data-selection-focus": selectionFocus ? "" : undefined,
					style: anchorStyle,
					disabled: locked,
					onBlur: () => { setSelectionFocus(false); },
					onClick: () => { if (open) { close(true); } else { show(); } }
				},
					h("span", { className: "mqs-icon" },
						showTeam
							? h(primitives.IconAgentsOutlineRegular, { size: 16 })
							: h(primitives.IconDataOutlineRegular, { size: 16 })
					),
					h("span", { className: "mqs-label" },
						current === undefined ? modelLabel : renderModelName(current.group, current.model, "trigger")
					),
					showTeam ? h("span", { className: "mqs-team-icon" }, h(primitives.IconAgentsOutlineRegular, { size: 14 })) : null,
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
					className: activePane === "team" ? "mqs-menu mqs-menu-team" : "mqs-menu",
					role: activePane === "team" ? "group" : "menu",
					"aria-label": activePane === "team" ? t("team.title") : t("menu.aria"),
					"aria-busy": busy || state.status === "loading",
					tabIndex: activePane === "team" ? -1 : undefined,
					style: anchorStyle,
					// The card is portaled out of the root wrapper, so key events
					// inside it need this handler to reach Escape/Tab/arrow logic.
					onKeyDown,
					onMouseDown: (event) => {
						// WebKit blurs a focused row before click unless mousedown keeps focus.
						if (event.target instanceof Element && event.target.closest("button") !== null) event.preventDefault();
					}
				}, activePaneContent), document.body) : null,
				modal,
				toastNode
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
			/** Bound while the host's Agent Teams service and config form are reachable. */
			let teamRuntime = null;
			ctx.inject(["remote", "remote:agentTeams"], (teamScope) => {
				const selectTeamMode = async (sessionId, enabled) => {
					const response = await teamScope.remote.agentTeams.setEnabled(sessionId, enabled);
					if (!response.ok) throw response.error;
					// Match the shipped seat: changing the session also updates the
					// default for new sessions. A failed save leaves the session switched
					// and returns a warning instead of undoing the choice.
					const settings = teamScope.get("configForms")?.get("agent-team");
					let saved;
					if (settings !== undefined) {
						saved = await settings.set("defaultEnabled", enabled).catch((error) => {
							teamScope.logger?.warn(error);
							return false;
						});
					}
					return saved === false ? t("team.defaultFailed") : null;
				};
				teamRuntime = selectTeamMode;
				teamScope.effect(() => () => {
					if (teamRuntime === selectTeamMode) teamRuntime = null;
				}, `${NS}: team`);
			});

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
							select: (selection) => (available ? directory.select(selection) : Promise.resolve(undefined)),
							selectTeamMode: async (enabled) => {
								const runtime = teamRuntime;
								if (runtime === null) throw new Error(t("team.unavailable"));
								return runtime(sessionId, enabled);
							},
							resolveText: (text) => (ctx.locale !== undefined && typeof ctx.locale.resolveText === "function"
								? ctx.locale.resolveText(text)
								: fallbackResolveText(text))
						};
					}
				}, ModelQuickSelect));
			});
		}

		return {
			inject: ["slots", "locale"],
			apply,
			// The price calendar is pure; the Node test reads it from here,
			// so both it and the menu use the one copy of the table.
			pricePeriod: { isHalfPrice: isDeepSeekHalfPrice, nextCheckDelay: nextPriceCheckDelay }
		};
	}
});
