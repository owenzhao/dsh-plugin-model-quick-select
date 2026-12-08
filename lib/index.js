/**
 * Host half of dsh-plugin-model-quick-select.
 *
 * The browser cannot be trusted with this state: the Desktop page runs on a
 * custom scheme whose web storage does not survive a restart, so anything kept
 * in `localStorage` comes back empty on the next launch. The Host owns one
 * small file instead — `<DSH_HOME>/state/model-quick-select.json` — and serves
 * it on one route:
 *
 *   GET  /model-quick-select      → { models: { "<provider>\0<model>": { n, t, effort, p } } }
 *   POST /model-quick-select      → the same snapshot after one recorded action:
 *        { action: 'switch', provider, model }        count one deliberate switch
 *        { action: 'effort', provider, model, effort } remember that model's effort
 *        { action: 'pin', provider, model }            pin that model
 *        { action: 'unpin', provider, model }          unpin that model
 *
 * `n` is how often the model was picked, `t` the last time it was picked, and
 * `effort` the reasoning level this user last chose *for that model*. The
 * effort is keyed by model on purpose: it is the level that model was given,
 * not one global preference carried across every provider. `p` is when the
 * model was pinned; it is present only while the model is pinned, and a pinned
 * model is never pruned even when it was never picked and carries no effort.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ROUTE = "/model-quick-select";
const STATE_DIR = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "state");
const STATE_FILE = join(STATE_DIR, "model-quick-select.json");
const MAX_BODY = 16 * 1024;
/** Keep the file small: only the most used models are worth remembering. */
const MAX_RECORDS = 120;
/** A record older than this, never used again, is dead weight. */
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 400;

function readState() {
	try {
		const parsed = JSON.parse(readFileSync(STATE_FILE, "utf8"));
		const models = parsed?.models;
		if (models === null || typeof models !== "object" || Array.isArray(models)) return { models: {} };
		const clean = {};
		for (const [key, record] of Object.entries(models)) {
			if (record === null || typeof record !== "object") continue;
			const n = Number.isFinite(record.n) && record.n > 0 ? Math.floor(record.n) : 0;
			const t = Number.isFinite(record.t) ? record.t : 0;
			const p = Number.isFinite(record.p) && record.p > 0 ? record.p : undefined;
			if (n === 0 && typeof record.effort !== "string" && p === undefined) continue;
			clean[key] = {
				n,
				t,
				...(typeof record.effort === "string" && record.effort !== "" ? { effort: record.effort } : {}),
				...(p === undefined ? {} : { p })
			};
		}
		return { models: clean };
	} catch {
		return { models: {} };
	}
}

function writeState(state) {
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(STATE_FILE, `${JSON.stringify({ version: 1, models: state.models }, null, "\t")}\n`);
}

/** Drop the least used and the stale records; the ranking is a shortlist, not a log. */
function prune(models) {
	const now = Date.now();
	const entries = Object.entries(models)
		.filter(([, record]) => record.n > 0 || typeof record.effort === "string" || typeof record.p === "number")
		.filter(([, record]) => typeof record.p === "number" || record.n > 0 || now - record.t < MAX_AGE_MS)
		.sort(([, left], [, right]) => (right.n - left.n) || (right.t - left.t));
	// Pinning is an explicit decision by the user, so pinned records are kept
	// outside the shortlist budget instead of competing with it.
	const pinned = entries.filter(([, record]) => typeof record.p === "number");
	const rest = entries.filter(([, record]) => typeof record.p !== "number").slice(0, MAX_RECORDS);
	return Object.fromEntries([...pinned, ...rest]);
}

/** The key the browser uses for one provider/model pair. */
function keyOf(provider, model) {
	return `${provider}\u0000${model}`;
}

/**
 * Apply one recorded action and return the new snapshot.
 * @param body - parsed request body.
 * @returns the snapshot to send back.
 */
function mutate(body) {
	const provider = typeof body.provider === "string" ? body.provider : "";
	const model = typeof body.model === "string" ? body.model : "";
	if (provider === "" || model === "") return { models: prune(readState().models) };
	const state = readState();
	const key = keyOf(provider, model);
	const previous = state.models[key] ?? { n: 0, t: 0 };
	const record = { ...previous };
	if (body.action === "switch") {
		record.n = previous.n + 1;
		record.t = Date.now();
	}
	if (body.action === "effort") {
		if (typeof body.effort === "string" && body.effort !== "") record.effort = body.effort;
		else delete record.effort;
		if (record.n === 0) record.t = Date.now();
	}
	if (body.action === "pin") {
		// Pin order must stay the order the user pinned in, so never let two
		// pins share a millisecond or a clock that steps back reorder them.
		const latest = Object.values(state.models)
			.reduce((max, other) => (typeof other.p === "number" && other.p > max ? other.p : max), 0);
		record.p = Math.max(Date.now(), latest + 1);
	}
	if (body.action === "unpin") delete record.p;
	state.models[key] = record;
	state.models = prune(state.models);
	writeState(state);
	return { models: state.models };
}

/**
 * Mount the ranking route.
 * @param ctx - the Host context; the row needs the web server, which headless
 * runs do not have.
 */
export function apply(ctx) {
	ctx.inject(["webServer"], (scoped) => {
		const dispose = scoped.webServer.register({
			kind: "exact",
			path: ROUTE,
			handler: (req, res) => {
				res.setHeader("content-type", "application/json; charset=utf-8");
				res.setHeader("cache-control", "no-store");
				if (req.method !== "POST") {
					res.end(JSON.stringify({ models: prune(readState().models) }));
					return;
				}
				let body = "";
				req.on("data", (chunk) => {
					body += chunk;
					if (body.length > MAX_BODY) req.destroy();
				});
				req.on("end", () => {
					let parsed;
					try {
						parsed = JSON.parse(body || "{}");
					} catch {
						res.statusCode = 400;
						res.end(JSON.stringify({ error: "invalid JSON body" }));
						return;
					}
					res.end(JSON.stringify(mutate(parsed !== null && typeof parsed === "object" ? parsed : {})));
				});
			}
		});
		scoped.effect(() => () => dispose(), "model-quick-select: ranking route");
	});
}
