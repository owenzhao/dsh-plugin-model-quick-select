import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/** Load the browser module's pure price calendar without a browser. */
function loadPricePeriod() {
	const source = readFileSync(fileURLToPath(new URL("../lib/client.js", import.meta.url)), "utf8");
	let registration;
	vm.runInNewContext(source, {
		window: { __ModuleLoader__: { load(value) { registration = value; } } }
	});
	const react = { createElement() {} };
	const plugin = registration.factory((name) => {
		if (name === "react") return react;
		if (name === "react-dom") return { createPortal() {} };
		if (name === "@deepseek-ai/dsh-client-ui-primitives") return {};
		throw new Error(`unexpected require: ${name}`);
	});
	return plugin.pricePeriod;
}

const beijing = (dateTime) => Date.parse(`${dateTime}+08:00`);

test("a Beijing weekday is peak only in the two official windows", () => {
	const { isHalfPrice } = loadPricePeriod();
	const cases = [
		["2026-12-18T08:59:59", true],
		["2026-12-18T09:00:00", false],
		["2026-12-18T11:59:59", false],
		["2026-12-18T12:00:00", true],
		["2026-12-18T13:59:59", true],
		["2026-12-18T14:00:00", false],
		["2026-12-18T17:59:59", false],
		["2026-12-18T18:00:00", true]
	];
	for (const [time, halfPrice] of cases) {
		assert.equal(isHalfPrice(beijing(time)), halfPrice, time);
	}
});

test("weekends, make-up working weekends and public holidays are all half price", () => {
	const { isHalfPrice } = loadPricePeriod();
	assert.equal(isHalfPrice(beijing("2026-12-19T10:00:00")), true); // Saturday
	assert.equal(isHalfPrice(beijing("2026-12-20T10:00:00")), true); // Sunday
	assert.equal(isHalfPrice(beijing("2026-09-20T10:00:00")), true); // 调休上班的周日
	assert.equal(isHalfPrice(beijing("2026-10-10T10:00:00")), true); // 调休上班的周六
	assert.equal(isHalfPrice(beijing("2026-10-01T10:00:00")), true); // 国庆
	assert.equal(isHalfPrice(beijing("2026-10-08T10:00:00")), false); // after 国庆
	assert.equal(isHalfPrice(beijing("2027-02-08T10:00:00")), true); // 春节
	assert.equal(isHalfPrice(beijing("2027-02-15T10:00:00")), false); // after 春节
});

test("the holiday list covers all 62 off days in the 2026 and 2027 notices", () => {
	const { isHalfPrice } = loadPricePeriod();
	const ranges = [
		["2026-01-01", "2026-01-03"], ["2026-02-15", "2026-02-23"],
		["2026-04-04", "2026-04-06"], ["2026-05-01", "2026-05-05"],
		["2026-06-19", "2026-06-21"], ["2026-09-25", "2026-09-27"],
		["2026-10-01", "2026-10-07"],
		["2027-01-01", "2027-01-03"], ["2027-02-05", "2027-02-13"],
		["2027-04-03", "2027-04-05"], ["2027-05-01", "2027-05-05"],
		["2027-06-09", "2027-06-09"], ["2027-09-15", "2027-09-15"],
		["2027-10-01", "2027-10-07"]
	];
	let count = 0;
	for (const [from, to] of ranges) {
		const day = new Date(`${from}T00:00:00Z`);
		const last = new Date(`${to}T00:00:00Z`);
		while (day <= last) {
			count += 1;
			assert.equal(isHalfPrice(beijing(`${day.toISOString().slice(0, 10)}T10:00:00`)), true, day.toISOString().slice(0, 10));
			day.setUTCDate(day.getUTCDate() + 1);
		}
	}
	assert.equal(count, 62);
});

test("the price check waits for the next whole hour", () => {
	const { nextCheckDelay } = loadPricePeriod();
	const hour = 60 * 60 * 1000;
	const cases = [
		["2026-12-18T17:00:00", hour],
		["2026-12-18T17:59:50", 10 * 1000],
		["2026-12-18T18:00:00", hour],
		["2027-02-15T08:30:00", 30 * 60 * 1000]
	];
	for (const [from, delay] of cases) {
		assert.equal(nextCheckDelay(beijing(from)), delay, from);
	}
	for (const from of ["2026-09-30T18:30:00", "2027-02-13T18:30:00"]) {
		const delay = nextCheckDelay(beijing(from));
		assert.ok(delay > 0 && delay <= hour, from);
		assert.equal((beijing(from) + delay) % hour, 0, from);
	}
});

test("the machine's own time zone does not change the answer", () => {
	const previous = process.env.TZ;
	process.env.TZ = "America/Los_Angeles";
	try {
		const { isHalfPrice } = loadPricePeriod();
		assert.equal(isHalfPrice(beijing("2026-12-18T09:00:00")), false);
		assert.equal(isHalfPrice(beijing("2026-12-18T08:00:00")), true);
	} finally {
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	}
});
