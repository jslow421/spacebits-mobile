import {
	alertsFor,
	follow,
	launchAnchor,
	legacyListing,
	listing,
	noteBadAnswer,
	planChanges,
	pruneFollowed,
	updateFollowed,
	type Followed,
	type PendingAlert,
} from "@/lib/reminders";

import { confirmed, makeLaunch, makeLegacyLaunch, precision, status, uuid } from "./helpers/fixtures";

const hour = 60 * 60_000;
const day = 24 * hour;
const now = Date.parse("2027-01-01T00:00:00Z");
const liftoff = Date.parse("2027-01-10T12:00:00Z");
const iso = (time: number) => new Date(time).toISOString();

const at = (time: number, id = uuid(7)) => makeLaunch({ id, ...confirmed(iso(time)) });
const timed = (time: number) => follow(at(time), now);
/** What the system holds after following a plan from nothing. */
const held = (followed: Followed[], when = now, exact = true): PendingAlert[] =>
	planChanges(followed, [], { now: when, exact }).schedule;
const ids = (...offsets: string[]) => offsets.map((offset) => `launch-reminder:${uuid(7)}:${offset}`);
/** An old reminder, as an earlier version saved it. */
const old: Followed<number> = {
	id: 7,
	title: "Crew-12",
	anchor: { time: liftoff, kind: "window" },
	seenAt: now,
};

describe("launchAnchor", () => {
	it("is the confirmed liftoff", () => {
		expect(launchAnchor(at(liftoff))).toEqual({ time: liftoff, kind: "liftoff" });
	});

	it("is never made from net or a window", () => {
		const launch = makeLaunch({
			net: iso(liftoff),
			window_start: iso(liftoff),
			window_end: iso(liftoff),
			net_precision: precision.minute,
		});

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

	it("never claims liftoff for an old reminder's window opening", () => {
		for (const { identifier, body } of alertsFor(old, true)) {
			expect(identifier).toMatch(/^launch-reminder:7:/);
			expect(body).toMatch(/^The launch window opens in /);
			expect(body).not.toMatch(/liftoff/i);
		}
	});

	it("gives the time rather than how long is left when it may be late", () => {
		for (const entry of [timed(liftoff), old]) {
			for (const { body } of alertsFor(entry, false)) {
				expect(body).not.toMatch(/\bin \d+ (minutes|hours?)\b/);
				expect(body).toContain("Jan 10");
			}
		}
		expect(alertsFor(old, false)[0].body).toMatch(/^The launch window opens (?!in )/);
		expect(alertsFor(timed(liftoff), false)[0].body).toMatch(/^Liftoff is scheduled for /);
	});

	it("has none without a time, or once paused", () => {
		expect(alertsFor(follow(makeLaunch(), now), true)).toEqual([]);
		expect(alertsFor({ ...old, paused: true }, true)).toEqual([]);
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

	it("cancels everything when the time is removed", () => {
		const untimed = follow(makeLaunch({ id: uuid(7) }), now);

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

	it("keeps old and new reminders apart", () => {
		const followed = [old, timed(liftoff)];

		expect(planChanges(followed, held(followed), options)).toEqual({ cancel: [], schedule: [] });
		expect(planChanges([timed(liftoff)], held(followed), options).cancel).toEqual(
			["24h", "1h", "10m"].map((offset) => `launch-reminder:7:${offset}`),
		);
	});
});

describe("followed launches", () => {
	const entry = timed(liftoff);
	/** Another launch, which only shows how far the schedule reaches. */
	const reaching = (time: string) => makeLaunch({ id: uuid(8), net: time });
	const update = (followed: Followed<string>[], rows: ReturnType<typeof makeLaunch>[], when = now) =>
		updateFollowed(followed, listing(rows, when), when);

	it("takes the new time of the same UUID", () => {
		expect(update([entry], [at(liftoff + day)])[0].anchor?.time).toBe(liftoff + day);
	});

	it("never takes on another launch with the same name and time", () => {
		const twin = at(liftoff + day, uuid(8));

		expect(update([entry], [twin])[0]).toMatchObject({ id: uuid(7), anchor: { time: liftoff } });
	});

	it.each([
		["goes on hold", { status: status.hold, liftoff_at: null }],
		["becomes an estimate", { net_precision: precision.month, liftoff_at: null }],
	])("drops the time, but not the follow, when a launch %s", (_, change) => {
		const [updated] = update([entry], [{ ...at(liftoff), ...change }]);

		expect(updated).toMatchObject({ id: uuid(7) });
		expect(updated.anchor).toBeUndefined();
	});

	it("remembers when a time was once it has gone by", () => {
		const after = liftoff + hour;
		const [updated] = update([entry], [{ ...at(liftoff), liftoff_at: null }], after);

		expect(updated.anchor?.time).toBe(liftoff);
		expect(planChanges([updated], [], { now: after, exact: true }).schedule).toEqual([]);
	});

	it("marks a launch as moved when the schedule reaches past its time without it", () => {
		const [moved] = update([entry], [reaching("2027-01-11T00:00:00Z")]);

		expect(moved.moved).toBe(true);
		expect(alertsFor(moved, true)).toEqual([]);
		expect(planChanges([moved], held([entry]), { now, exact: true }).cancel).toHaveLength(3);
	});

	it.each([
		["ends before its time", [reaching("2027-01-09T00:00:00Z")]],
		["ends at its time", [reaching("2027-01-10T12:00:00Z")]],
		["is empty", []],
	])("keeps a missing launch as it was when the schedule %s", (_, rows) => {
		expect(update([entry], rows)).toEqual([entry]);
	});

	it("doesn't call a launch moved once its time has passed", () => {
		// Launches leave the feed after they fly.
		expect(update([entry], [reaching("2027-01-20T00:00:00Z")], liftoff + hour)).toEqual([entry]);
	});

	it("takes a moved launch back once it's listed again", () => {
		const [moved] = update([entry], [reaching("2027-01-11T00:00:00Z")]);
		const [back] = update([moved], [at(liftoff + 20 * day)]);

		expect(back.moved).toBeUndefined();
		expect(alertsFor(back, true)).toHaveLength(3);
	});

	it("keeps a launch for weeks after its time, in case it slipped", () => {
		expect(pruneFollowed([entry], liftoff + 27 * day)).toEqual([entry]);
		expect(pruneFollowed([entry], liftoff + 29 * day)).toEqual([]);
	});

	it("keeps a moved launch through a slip of more than four weeks", () => {
		const [moved] = update([entry], [reaching("2027-01-11T00:00:00Z")]);

		expect(pruneFollowed([moved], liftoff + 60 * day)).toEqual([moved]);
		expect(pruneFollowed([moved], now + 91 * day)).toEqual([]);
	});

	it("forgets a launch without a time only after months out of the feed", () => {
		const untimed = follow(makeLaunch(), now);

		expect(pruneFollowed([untimed], now + 89 * day)).toEqual([untimed]);
		expect(pruneFollowed([untimed], now + 91 * day)).toEqual([]);
	});
});

describe("old reminders", () => {
	it("follow the old schedule by their numbers", () => {
		const rows = [makeLegacyLaunch({ id: 7, t0: iso(liftoff + day) })];

		expect(updateFollowed([old], legacyListing(rows, now), now)[0].anchor).toEqual({
			time: liftoff + day,
			kind: "liftoff",
		});
	});

	it("are never paused by one bad answer, however long ago the schedule listed them", () => {
		const stale = { ...old, seenAt: now - 10 * day };

		expect(noteBadAnswer([stale], now)[0].paused).toBeUndefined();
		expect(noteBadAnswer([stale], now)[0].failingSince).toBe(now);
	});

	it("are paused once bad answers have been seen for a day", () => {
		const failing = noteBadAnswer([old], now);
		// The same answer looked at again, or another within the day, pauses nothing.
		expect(noteBadAnswer(failing, now)).toEqual(failing);
		expect(noteBadAnswer(failing, now + day - 1)[0].paused).toBeUndefined();

		const paused = noteBadAnswer(failing, now + day);
		expect(paused[0]).toMatchObject({ paused: true, failingSince: now });
		expect(noteBadAnswer(paused, now + day + 1)[0].paused).toBe(true);
	});
});
