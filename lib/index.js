/**
 * Host half of @owenzhao_is_here/dsh-model-quick-select.
 *
 * The browser cannot be trusted with this state: the Desktop page runs on a
 * custom scheme whose web storage does not survive a restart, so anything kept
 * in `localStorage` comes back empty on the next launch. The Host owns one
 * small file instead — `<DSH_HOME>/state/model-quick-select.json` — and serves
 * it on one route:
 *
 *   GET  /model-quick-select      → { models: { "<provider>\0<model>": { n, t, effort } }, pins: [...] }
 *   POST /model-quick-select      → the same snapshot after one recorded action:
 *        { action: 'switch', provider, model, effort? }   count one switch, and when
 *                                                   `effort` is present (a string, or
 *                                                   null for the model's default) make
 *                                                   it that model's remembered level
 *        { action: 'effort', provider, model, effort }  remember that model's effort
 *        { action: 'pin', provider, model, effort? }    pin that model at that level
 *        { action: 'unpin', provider, model, effort? }  unpin exactly that pair
 *
 * `n` is how often the model was picked, `t` the last time it was picked, and
 * `effort` the reasoning level this user last chose *for that model*. The
 * effort is keyed by model on purpose: it is the level that model was given,
 * not one global preference carried across every provider.
 *
 * A pin is not a flag on the model: it is a `(provider, model, effort)` triple
 * in its own `pins` list, in the order it was pinned. That is what lets the same
 * model be pinned twice at two levels, and what keeps a pin at the level it was
 * pinned at after the user changes the current selection's level.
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
/** Pins are explicit decisions, so they get their own, much higher budget. */
const MAX_PINS = 64;
/** A record older than this, never used again, is dead weight. */
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 400;

/** The key the browser uses for one provider/model pair. */
function keyOf(provider, model) {
	return `${provider}\u0000${model}`;
}

/** The identity of one pin: the same model at another level is another pin. */
function pinId(provider, model, effort) {
	return `${provider}\u0000${model}\u0000${effort ?? ""}`;
}

/** A level the Host is willing to store, or undefined for "no level". */
function levelOf(value) {
	return typeof value === "string" && value !== "" ? value : undefined;
}

function readState() {
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(STATE_FILE, "utf8"));
	} catch {
		return { models: {}, pins: [], migrated: false };
	}
	const models = {};
	const pins = [];
	let migrated = false;
	const source = parsed?.models;
	if (source !== null && typeof source === "object" && !Array.isArray(source)) {
		for (const [key, record] of Object.entries(source)) {
			if (record === null || typeof record !== "object") continue;
			const n = Number.isFinite(record.n) && record.n > 0 ? Math.floor(record.n) : 0;
			const t = Number.isFinite(record.t) ? record.t : 0;
			const effort = levelOf(record.effort);
			const pinned = Number.isFinite(record.p) && record.p > 0 ? record.p : undefined;
			if (pinned !== undefined) {
				// Version 1 pinned a model and let the record's effort drift with the
				// selection; version 2 pins the model at one level. The level the
				// record carried at migration time is the only trace of what that pin
				// meant, so the pin adopts it and the record stops being a pin.
				migrated = true;
				const separator = key.indexOf("\u0000");
				if (separator > 0) {
					pins.push({
						provider: key.slice(0, separator),
						model: key.slice(separator + 1),
						...(effort === undefined ? {} : { effort }),
						at: pinned
					});
				}
			}
			if (n === 0 && effort === undefined) continue;
			models[key] = { n, t, ...(effort === undefined ? {} : { effort }) };
		}
	}
	if (Array.isArray(parsed?.pins)) {
		for (const value of parsed.pins) {
			if (value === null || typeof value !== "object") continue;
			const provider = typeof value.provider === "string" ? value.provider : "";
			const model = typeof value.model === "string" ? value.model : "";
			if (provider === "" || model === "") continue;
			const effort = levelOf(value.effort);
			pins.push({
				provider,
				model,
				...(effort === undefined ? {} : { effort }),
				at: Number.isFinite(value.at) && value.at > 0 ? value.at : 0
			});
		}
	}
	return { models, pins: orderPins(pins), migrated };
}

/** One pin per `(provider, model, effort)`, oldest first, newest pins kept. */
function orderPins(pins) {
	const seen = new Set();
	const unique = [];
	for (const pin of [...pins].sort((left, right) => left.at - right.at)) {
		const id = pinId(pin.provider, pin.model, pin.effort);
		if (seen.has(id)) continue;
		seen.add(id);
		unique.push(pin);
	}
	return unique.slice(-MAX_PINS);
}

function writeState(state) {
	mkdirSync(STATE_DIR, { recursive: true });
	const next = {
		version: 2,
		models: state.models,
		pins: orderPins(state.pins)
	};
	writeFileSync(STATE_FILE, `${JSON.stringify(next, null, "\t")}\n`);
}

/** Drop the least used and the stale records; the ranking is a shortlist, not a log. */
function prune(models) {
	const now = Date.now();
	const entries = Object.entries(models)
		.filter(([, record]) => record.n > 0 || typeof record.effort === "string")
		.filter(([, record]) => record.n > 0 || now - record.t < MAX_AGE_MS)
		.sort(([, left], [, right]) => (right.n - left.n) || (right.t - left.t));
	return Object.fromEntries(entries.slice(0, MAX_RECORDS));
}

/**
 * Apply one recorded action and return the new snapshot.
 * @param body - parsed request body.
 * @returns the snapshot to send back.
 */
function mutate(body) {
	const provider = typeof body.provider === "string" ? body.provider : "";
	const model = typeof body.model === "string" ? body.model : "";
	const state = readState();
	if (provider === "" || model === "") return { models: prune(state.models), pins: state.pins };
	const key = keyOf(provider, model);
	const previous = state.models[key] ?? { n: 0, t: 0 };
	const record = { ...previous };
	const effort = levelOf(body.effort);
	if (body.action === "switch") {
		record.n = previous.n + 1;
		record.t = Date.now();
		// A switch that names a level also makes that level what this model
		// remembers. A plain switch carries no `effort` field at all and leaves
		// the remembered level alone.
		if (Object.prototype.hasOwnProperty.call(body, "effort")) {
			if (effort === undefined) delete record.effort;
			else record.effort = effort;
		}
	}
	if (body.action === "effort") {
		if (effort === undefined) delete record.effort;
		else record.effort = effort;
		if (record.n === 0) record.t = Date.now();
	}
	if (body.action === "pin") {
		const id = pinId(provider, model, effort);
		if (!state.pins.some((pin) => pinId(pin.provider, pin.model, pin.effort) === id)) {
			// Pin order must stay the order the user pinned in, so never let two
			// pins share a millisecond or a clock that steps back reorder them.
			const latest = state.pins.reduce((max, pin) => (pin.at > max ? pin.at : max), 0);
			state.pins = [...state.pins, {
				provider,
				model,
				...(effort === undefined ? {} : { effort }),
				at: Math.max(Date.now(), latest + 1)
			}];
		}
	}
	if (body.action === "unpin") {
		const id = pinId(provider, model, effort);
		state.pins = state.pins.filter((pin) => pinId(pin.provider, pin.model, pin.effort) !== id);
	}
	state.models[key] = record;
	const next = { models: prune(state.models), pins: orderPins(state.pins) };
	writeState(next);
	return next;
}

function snapshot() {
	const state = readState();
	const next = { models: prune(state.models), pins: state.pins };
	// The version-1 file is rewritten on the first read, so the pin format is
	// not left behind by a user who only ever opens the menu.
	if (state.migrated) writeState(next);
	return next;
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
					res.end(JSON.stringify(snapshot()));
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
