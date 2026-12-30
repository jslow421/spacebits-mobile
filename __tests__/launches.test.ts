import type { Launch } from "@/api/models";
import {
	countdown,
	hasPassed,
	launchDescriptions,
	launchSite,
	launchSubtitle,
	launchTitle,
	nextLaunch,
	parseTime,
	launchesBefore,
	isStale,
	isScheduleOutdated,
} from "@/lib/launches";

import { makeLaunch } from "./helpers/fixtures";

const now = Date.parse("2027-01-01T00:00:00Z");

describe("parseTime", () => {
	it("accepts exact, zoned times", () => {
		expect(parseTime("2027-01-01T00:00Z")).toBe(now);
		expect(parseTime("2027-01-01T01:00:00+01:00")).toBe(now);
		expect(parseTime("2026-12-31T19:00:00-0500")).toBe(now);
	});

	it.each([null, undefined, "", "2027-01-01", "2027-01-01T00:00:00", "Q1 2027", "2027-13-01T00:00Z"])(
		"rejects %p",
		(value) => expect(parseTime(value)).toBeUndefined(),
	);
});

describe("isScheduleOutdated", () => {
	const hour = 60 * 60_000;

	it("is true only once the schedule was collected more than two hours ago", () => {
		const collectedAt = "2027-01-01T00:00:00Z";

		expect(isScheduleOutdated(collectedAt, now)).toBe(false);
		expect(isScheduleOutdated(collectedAt, now + 2 * hour)).toBe(false);
		expect(isScheduleOutdated(collectedAt, now + 2 * hour + 1)).toBe(true);
	});

	it("reads long fractions of a second", () => {
		expect(isScheduleOutdated("2027-01-01T00:00:00.123456789Z", now + 3 * hour)).toBe(true);
	});

	it.each([undefined, "", "yesterday", "2027-01-01", "2027-01-01T00:00:00", null, 1_700_000_000])(
		"takes a schedule as it is when collected_at is %p",
		(value) => expect(isScheduleOutdated(value as string, now + 30 * 24 * hour)).toBe(false),
	);
});

describe("launch text", () => {
	it("uses the name, falling back to the provider when it is missing or TBD", () => {
		expect(launchTitle(makeLaunch({ name: " Crew-12 " }))).toBe("Crew-12");
		expect(launchTitle(makeLaunch({ name: "TBD" }))).toBe("SpaceX mission");
		expect(launchTitle(makeLaunch({ name: null, provider: null }))).toBe("Mission TBD");
	});

	it("joins the vehicle and provider", () => {
		expect(launchSubtitle(makeLaunch())).toBe("Falcon 9 · SpaceX");
		expect(launchSubtitle(makeLaunch({ vehicle: null, provider: null }))).toBe("Vehicle TBD");
	});

	it("joins the parts of the launch site that exist", () => {
		expect(launchSite(makeLaunch())).toBe("SLC-40, Cape Canaveral SFS, Florida, USA");
		expect(launchSite(makeLaunch({ pad: null }))).toBeUndefined();
	});

	it("removes blank and repeated descriptions", () => {
		const launch = makeLaunch({
			launch_description: "Same text.",
			mission_description: " Same text. ",
			missions: [
				{ id: 1, name: null, description: "Other text." },
				{ id: 2, name: null, description: "  " },
			],
		});
		expect(launchDescriptions(launch)).toEqual(["Same text.", "Other text."]);
	});
});

describe("nextLaunch", () => {
	const at = (iso: string) => String(Date.parse(iso) / 1000);
	const passed = makeLaunch({ id: 1, t0: "2026-12-31T00:00Z", sort_date: at("2026-12-31T00:00Z") });
	const undated = makeLaunch({ id: 2 });
	const later = makeLaunch({ id: 3, t0: "2027-02-01T00:00Z", sort_date: at("2027-02-01T00:00Z") });
	const windowOnly = makeLaunch({ id: 4, win_open: "2027-01-02T00:00Z", sort_date: at("2027-01-02T00:00Z") });

	it("picks the earliest by sort date, with or without an exact liftoff", () => {
		expect(nextLaunch([passed, undated, later, windowOnly], now)).toBe(windowOnly);
	});

	it("keeps feed order when sort dates are missing", () => {
		const first = makeLaunch({ id: 5 });
		expect(nextLaunch([passed, first, undated], now)).toBe(first);
		expect(nextLaunch([passed], now)).toBeUndefined();
	});

	it("treats a launch as passed from its liftoff time", () => {
		expect(hasPassed(makeLaunch({ t0: "2027-01-01T00:00Z" }), now)).toBe(true);
		expect(hasPassed(undated, now)).toBe(false);
	});

	it("uses the window close when there is no liftoff time", () => {
		expect(hasPassed(makeLaunch({ win_close: "2027-01-01T00:00Z" }), now)).toBe(true);
		expect(hasPassed(makeLaunch({ win_close: "2027-01-01T01:00Z" }), now)).toBe(false);
		expect(hasPassed(makeLaunch({ t0: "2027-01-02T00:00Z", win_close: "2026-12-31T00:00Z" }), now)).toBe(false);
	});
});

describe("launchesBefore", () => {
	const end = now + 12 * 60 * 60_000;
	const names = (launches: Launch[]) => launchesBefore(launches, end, now).map(({ name }) => name);

	it("lists what has a liftoff time or window before then, soonest first", () => {
		expect(
			names([
				makeLaunch({ name: "Window", win_open: "2027-01-01T03:00Z" }),
				makeLaunch({ name: "Liftoff", t0: "2027-01-01T01:00Z" }),
				makeLaunch({ name: "Open", win_open: "2026-12-31T22:00Z", win_close: "2027-01-01T02:00Z" }),
				makeLaunch({ name: "Later", t0: "2027-01-01T12:00Z" }),
			]),
		).toEqual(["Open", "Liftoff", "Window"]);
	});

	it("leaves out what has passed", () => {
		expect(
			names([
				makeLaunch({ name: "Flown", t0: "2026-12-31T23:00Z" }),
				makeLaunch({ name: "Closed", win_open: "2026-12-31T20:00Z", win_close: "2026-12-31T23:00Z" }),
				makeLaunch({ name: "Long open", win_open: "2026-12-30T20:00Z" }),
			]),
		).toEqual([]);
	});

	it("counts a window with no closing time as over a day after it opened", () => {
		const stale = makeLaunch({ win_open: "2026-12-30T20:00Z" });

		expect(isStale(stale, now)).toBe(true);
		expect(isStale(makeLaunch({ win_open: "2026-12-31T20:00Z" }), now)).toBe(false);
		expect(isStale(makeLaunch({ win_open: "2026-12-30T20:00Z", win_close: "2027-01-02T00:00Z" }), now)).toBe(false);
		expect(isStale(makeLaunch({ date_str: "Q1 2027" }), now)).toBe(false);
	});

	it("doesn't make a time out of a date", () => {
		const sort_date = String(now / 1000 + 3600);

		expect(names([makeLaunch({ name: "Vague", date_str: "Jan 01", sort_date })])).toEqual([]);
	});
});

describe("countdown", () => {
	it("splits the time left into units", () => {
		const until = now + ((2 * 86_400 + 3 * 3600 + 4 * 60 + 5) * 1000 - 500);
		expect(countdown(until, now)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5 });
	});

	it("never goes below zero", () => {
		expect(countdown(now - 5000, now)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
	});
});
