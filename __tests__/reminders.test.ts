import {
	alertsFor,
	follow,
	launchAnchor,
	planChanges,
	pruneFollowed,
	updateFollowed,
	type Followed,
	type PendingAlert,
} from "@/lib/reminders";

import { makeLaunch } from "./helpers/fixtures";

const hour = 60 * 60_000;
const day = 24 * hour;
const now = Date.parse("2027-01-01T00:00:00Z");
const liftoff = Date.parse("2027-01-10T12:00:00Z");

const timed = (time: number) => follow(makeLaunch({ id: 7, t0: new Date(time).toISOString() }), now);
/** What the system holds after following a plan from nothing. */
const held = (followed: Followed[], at = now, exact = true): PendingAlert[] =>
	planChanges(followed, [], { now: at, exact }).schedule;
const ids = (...offsets: string[]) => offsets.map((offset) => `launch-reminder:7:${offset}`);

describe("launchAnchor", () => {
	it("uses the liftoff time when there is one", () => {
		const launch = makeLaunch({ t0: "2027-01-10T12:00Z", win_open: "2027-01-10T11:00Z" });
		expect(launchAnchor(launch)).toEqual({ time: liftoff, kind: "liftoff" });
	});

	it("falls back to the window opening, and says that's what it is", () => {
		const launch = makeLaunch({ win_open: "2027-01-10T12:00Z" });
		expect(launchAnchor(launch)).toEqual({ time: liftoff, kind: "window" });
	});

	it("never goes by the sort date or the date for display", () => {
		const launch = makeLaunch({ sort_date: String(liftoff / 1000), date_str: "Jan 10", win_open: "2027-01-10" });
		expect(launchAnchor(launch)).toBeUndefined();
	});
});

describe("alerts", () => {
	it("counts back 24 hours, 1 hour and 10 minutes from the time", () => {
		const alerts = alertsFor(timed(liftoff), true);

		expect(alerts.map(({ identifier }) => identifier)).toEqual(ids("24h", "1h", "10m"));
		expect(alerts.map(({ fireAt }) => liftoff - fireAt)).toEqual([day, hour, 10 * 60_000]);
		expect(alerts[1].body).toMatch(/^Liftoff is scheduled in 1 hour: .*Jan 10/);
	});

	it("never claims liftoff for a window opening", () => {
		const entry = follow(makeLaunch({ win_open: "2027-01-10T12:00Z" }), now);

		for (const { body } of alertsFor(entry, true)) {
			expect(body).toMatch(/^The launch window opens in /);
			expect(body).not.toMatch(/liftoff/i);
		}
	});

	it("gives the time rather than how long is left when it may be late", () => {
		const window = follow(makeLaunch({ win_open: "2027-01-10T12:00Z" }), now);

		for (const entry of [timed(liftoff), window]) {
			for (const { body } of alertsFor(entry, false)) {
				expect(body).not.toMatch(/\bin \d+ (minutes|hours?)\b/);
				expect(body).toContain("Jan 10");
			}
		}
		expect(alertsFor(window, false)[0].body).toMatch(/^The launch window opens (?!in )/);
		expect(alertsFor(timed(liftoff), false)[0].body).toMatch(/^Liftoff is scheduled for /);
	});

	it("has none without a time", () => {
		expect(alertsFor(follow(makeLaunch(), now), true)).toEqual([]);
	});
});

describe("planChanges", () => {
	const options = { now, exact: true };

	it("schedules each alert that is still to come", () => {
		const plan = planChanges([timed(liftoff)], [], options);

		expect(plan.schedule.map(({ identifier }) => identifier)).toEqual(ids("24h", "1h", "10m"));
		expect(plan.cancel).toEqual([]);
	});

	it("leaves out alerts whose time has passed", () => {
		const { schedule } = planChanges([timed(now + 2 * hour)], [], options);

		expect(schedule.map(({ identifier }) => identifier)).toEqual(ids("1h", "10m"));
		expect(planChanges([timed(now + 60_000)], [], options).schedule).toEqual([]);
	});

	it("changes nothing when the alerts are already set", () => {
		const followed = [timed(liftoff)];

		expect(planChanges(followed, held(followed), options)).toEqual({ cancel: [], schedule: [] });
	});

	it("cancels and reschedules when the time moves", () => {
		const plan = planChanges([timed(liftoff + hour)], held([timed(liftoff)]), options);

		expect(plan.cancel).toEqual(ids("24h", "1h", "10m"));
		expect(plan.schedule.map(({ fireAt }) => fireAt)).toEqual([
			liftoff + hour - day,
			liftoff,
			liftoff + 50 * 60_000,
		]);
	});

	it("drops alerts that a time moving earlier has made impossible", () => {
		const plan = planChanges([timed(now + 30 * 60_000)], held([timed(liftoff)]), options);

		expect(plan.cancel).toEqual(ids("24h", "1h", "10m"));
		expect(plan.schedule.map(({ identifier }) => identifier)).toEqual(ids("10m"));
	});

	it("reschedules when only what happens at the time changes", () => {
		const window = follow(makeLaunch({ id: 7, win_open: new Date(liftoff).toISOString() }), now);

		expect(planChanges([timed(liftoff)], held([window]), options).schedule).toHaveLength(3);
	});

	it("cancels everything when the time is removed", () => {
		const untimed = follow(makeLaunch({ id: 7 }), now);

		expect(planChanges([untimed], held([timed(liftoff)]), options)).toEqual({
			cancel: ids("24h", "1h", "10m"),
			schedule: [],
		});
	});

	it("cancels the alerts of a launch that is no longer followed, and nothing else", () => {
		const other = { identifier: "something-else" };

		expect(planChanges([], [...held([timed(liftoff)]), other], options).cancel).toEqual(ids("24h", "1h", "10m"));
	});

	it("leaves a due alert that hasn't arrived yet", () => {
		// An inexact alarm can be late. Gaining exact timing must not remove it either.
		const followed = [timed(liftoff)];
		const late = held(followed, now, false);
		const plan = planChanges(followed, late, { now: liftoff - day + 60_000, exact: true });

		expect(plan.cancel).toEqual(ids("1h", "10m"));
		expect(plan.schedule.map(({ identifier }) => identifier)).toEqual(ids("1h", "10m"));
	});

	it("schedules everything again when asked to rearm", () => {
		const followed = [timed(liftoff)];
		const plan = planChanges(followed, held(followed), { ...options, rearm: true });

		expect(plan.cancel).toEqual([]);
		expect(plan.schedule).toHaveLength(3);
	});
});

describe("followed launches", () => {
	const entry = timed(liftoff);

	it("takes the new time from a newer response", () => {
		const moved = makeLaunch({ id: 7, t0: "2027-01-11T12:00Z" });

		expect(updateFollowed([entry], [moved], now + 1)[0].anchor?.time).toBe(liftoff + day);
	});

	it("keeps a launch that has left the feed", () => {
		expect(updateFollowed([entry], [makeLaunch({ id: 8 })], now + 1)).toEqual([entry]);
	});

	/** A feed entry that only shows how far the schedule reaches. */
	const listing = (iso: string) => makeLaunch({ id: 8, sort_date: String(Date.parse(iso) / 1000) });

	it("marks a launch as moved when the schedule reaches past its time without it", () => {
		const [moved] = updateFollowed([entry], [listing("2027-01-11T00:00Z")], now);

		expect(moved.moved).toBe(true);
		expect(alertsFor(moved, true)).toEqual([]);
		expect(planChanges([moved], held([entry]), { now, exact: true }).cancel).toHaveLength(3);
	});

	it.each([
		["ends before its time", [listing("2027-01-09T00:00Z")]],
		["ends at its time", [listing("2027-01-10T12:00Z")]],
		["has no sort dates", [makeLaunch({ id: 8 })]],
		["is empty", []],
	])("keeps a missing launch as it was when the schedule %s", (_, launches) => {
		expect(updateFollowed([entry], launches, now)).toEqual([entry]);
	});

	it("doesn't call a launch moved once its time has passed", () => {
		// Launches leave the feed after they fly.
		expect(updateFollowed([entry], [listing("2027-01-20T00:00Z")], liftoff + hour)).toEqual([entry]);
	});

	it("takes a moved launch back once it's listed again", () => {
		const [moved] = updateFollowed([entry], [listing("2027-01-11T00:00Z")], now);
		const [back] = updateFollowed([moved], [makeLaunch({ id: 7, t0: "2027-02-01T12:00Z" })], now);

		expect(back.moved).toBeUndefined();
		expect(alertsFor(back, true)).toHaveLength(3);
	});

	it("keeps a launch for weeks after its time, in case it slipped", () => {
		expect(pruneFollowed([entry], liftoff + 27 * day)).toEqual([entry]);
		expect(pruneFollowed([entry], liftoff + 29 * day)).toEqual([]);
	});

	it("keeps a moved launch through a slip of more than four weeks", () => {
		const [moved] = updateFollowed([entry], [listing("2027-01-11T00:00Z")], now);

		expect(pruneFollowed([moved], liftoff + 60 * day)).toEqual([moved]);
		expect(pruneFollowed([moved], now + 91 * day)).toEqual([]);
	});

	it("forgets a launch without a time only after months out of the feed", () => {
		const untimed = follow(makeLaunch(), now);

		expect(pruneFollowed([untimed], now + 89 * day)).toEqual([untimed]);
		expect(pruneFollowed([untimed], now + 91 * day)).toEqual([]);
	});
});
