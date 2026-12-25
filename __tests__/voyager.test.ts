import { planPassChanges } from "@/lib/iss/alerts";
import { planChanges } from "@/lib/reminders";
import {
	formatSignalTime,
	freshnessOf,
	isDeepSpaceFeed,
	kilometers,
	pingAlert,
	planPingChanges,
	voyagerEstimate,
	type DeepSpaceFeed,
} from "@/lib/voyager";

import { makeDeepSpace } from "./helpers/fixtures";

const hour = 60 * 60_000;
const day = 24 * hour;
const asOf = Date.parse("2026-12-25T00:00:00Z");
const feed = (estimate?: object | null) => makeDeepSpace(estimate) as unknown as DeepSpaceFeed;

describe("the deep space feed", () => {
	it("is accepted only in the version the app reads", () => {
		expect(isDeepSpaceFeed(feed())).toBe(true);
		expect(isDeepSpaceFeed({ ...feed(), schemaVersion: 2 } as unknown as DeepSpaceFeed)).toBe(false);
		expect(isDeepSpaceFeed({ schemaVersion: 1 } as DeepSpaceFeed)).toBe(false);
		expect(isDeepSpaceFeed(null as unknown as DeepSpaceFeed)).toBe(false);
	});

	it("gives Voyager 1’s estimate", () => {
		expect(voyagerEstimate(feed(), asOf + hour)).toMatchObject({ distanceAu: 173.510041219107 });
	});

	it.each<[string, object | null]>([
		["no estimate", null],
		["a date that isn’t exact", { asOfUtc: "2026-12-25" }],
		["a date still to come", { asOfUtc: "2026-12-26T00:00:00Z" }],
		["a distance that isn’t positive", { distanceAu: 0 }],
		["a signal time that isn’t a number", { oneWayLightTimeSeconds: "86582" }],
	])("gives nothing for %s", (_, estimate) => {
		expect(voyagerEstimate(feed(estimate), asOf + hour)).toBeUndefined();
	});

	it("gives nothing when Voyager 1 isn’t listed", () => {
		const others = { schemaVersion: 1, spacecraft: [null, { id: "voyager-2" }] } as unknown as DeepSpaceFeed;

		expect(voyagerEstimate(others, asOf)).toBeUndefined();
	});

	it.each([
		[36 * hour, "current"],
		[36 * hour + 1, "stale"],
		[7 * day, "stale"],
		[7 * day + 1, "expired"],
	])("calls an estimate %d ms old %s", (age, freshness) => {
		expect(freshnessOf(voyagerEstimate(feed(), asOf)!, asOf + age)).toBe(freshness);
	});

	it("converts for display", () => {
		expect(formatSignalTime(86582.340612)).toBe("24 hours 3 minutes");
		expect(formatSignalTime(3660)).toBe("1 hour 1 minute");
		expect(Math.round(kilometers(1))).toBe(149_597_871);
	});
});

describe("planning the ping’s alert", () => {
	const ping = { sentAt: asOf, arrivesAt: asOf + day };
	const alert = pingAlert(ping, true);
	const held = { identifier: alert.identifier, fireAt: alert.fireAt, signature: alert.signature };
	const options = { now: asOf + hour, exact: true };

	it("schedules the one alert, and leaves it alone once held", () => {
		expect(planPingChanges(ping, [], options)).toEqual({ cancel: [], schedule: alert });
		expect(planPingChanges(ping, [held], options)).toEqual({ cancel: [], schedule: undefined });
		expect(alert.fireAt).toBe(ping.arrivesAt);
	});

	it("schedules it again on a new run, or when exact timing is gained", () => {
		expect(planPingChanges(ping, [held], { ...options, rearm: true }).schedule).toEqual(alert);
		const late = pingAlert(ping, false);
		const inexact = { ...held, signature: late.signature };
		expect(planPingChanges(ping, [inexact], options)).toEqual({ cancel: [alert.identifier], schedule: alert });
	});

	it("keeps one that is due, as an inexact alarm can still be waiting", () => {
		for (const rearm of [false, true]) {
			const due = { now: ping.arrivesAt + hour, exact: false, rearm };
			expect(planPingChanges(ping, [held], due)).toEqual({ cancel: [], schedule: undefined });
		}
	});

	it("cancels another ping’s alert, and any with no ping", () => {
		const old = { ...held, identifier: "voyager-ping:1" };

		expect(planPingChanges(ping, [old, held], options).cancel).toEqual(["voyager-ping:1"]);
		expect(planPingChanges(undefined, [held], options)).toEqual({ cancel: [held.identifier], schedule: undefined });
	});

	it("says nothing that a late delivery would make untrue", () => {
		expect(`${alert.title} ${alert.body}`).not.toMatch(/\bnow\b|just|today| in \d/i);
		expect(alert.body).toContain("Nothing was really transmitted.");
	});

	it("is left alone by launch reminders and pass alerts, which it leaves alone too", () => {
		const others = [{ identifier: "launch-reminder:1:24h" }, { identifier: "iss-pass:1" }];

		expect(planPingChanges(undefined, others, options).cancel).toEqual([]);
		expect(planChanges([], [held], options).cancel).toEqual([]);
		expect(planPassChanges([], [held], options).cancel).toEqual([]);
	});
});
