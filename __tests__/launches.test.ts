import type { Launch } from "@/api/models";
import {
	coarseDate,
	countdown,
	hasPassed,
	isLaunchesResponse,
	isOver,
	isScheduleOutdated,
	launchesBefore,
	launchSite,
	launchSubtitle,
	launchTitle,
	launchWindow,
	liftoffTime,
	nextLaunch,
	parseTime,
	periodEnd,
	scheduledLaunches,
	statusLabel,
} from "@/lib/launches";
import { rocketImage } from "@/lib/rocket-image";

import { confirmed, makeLaunch, precision, schedule, status, uuid } from "./helpers/fixtures";
import snapshot from "./helpers/snapshot.json";

const now = Date.parse("2027-01-01T00:00:00Z");
const hour = 60 * 60_000;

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

describe("a response", () => {
	const good = makeLaunch();
	const accepts = (launches: unknown[], updatedAt: unknown = "2027-01-01T00:00:00Z") =>
		isLaunchesResponse(schedule(launches, updatedAt as string));

	it("is accepted as the backend sends it", () => {
		expect(isLaunchesResponse(snapshot as never)).toBe(true);
	});

	it("can be empty", () => {
		expect(accepts([])).toBe(true);
	});

	it("can leave out everything but the ID, name and date", () => {
		expect(accepts([{ id: uuid(1), name: "Bare", net: "2027-01-02T00:00:00Z" }])).toBe(true);
	});

	it("can carry statuses and precisions this version doesn't know, with empty labels", () => {
		expect(accepts([{ ...good, status: { id: 99, name: "", abbrev: "" }, net_precision: { id: 42 } }])).toBe(true);
	});

	it.each([
		["a numeric ID", { id: 12 }],
		["an ID that isn't a UUID", { id: "crew-12" }],
		["no name", { name: " " }],
		["no date", { net: null }],
		["a bare date", { net: "2027-01-02" }],
		["a liftoff time that isn't one", { liftoff_at: "soon" }],
		["a window bound that isn't a time", { window_start: 1 }],
		["text that isn't", { mission: 5 }],
		["a status without an ID", { status: { name: "Go" } }],
		["a precision that is a string", { net_precision: "MIN" }],
		["a probability over 100", { probability: 101 }],
		["a probability that is text", { probability: "50" }],
	])("is refused whole for a row with %s", (_, fault) => {
		expect(accepts([makeLaunch({ id: uuid(2) }), { ...good, ...fault }])).toBe(false);
	});

	it("is refused for a repeated ID", () => {
		expect(accepts([good, good])).toBe(false);
	});

	it.each([undefined, "", "yesterday", "2027-01-01", 1_700_000_000])("is refused with updated_at %p", (value) => {
		expect(isLaunchesResponse({ updated_at: value as string, launches: [] })).toBe(false);
	});

	it.each([null, {}, { launches: { result: [] } }, { updated_at: "2027-01-01T00:00:00Z" }, { message: "x" }])(
		"is refused when shaped like %p",
		(value) => expect(isLaunchesResponse(value as never)).toBe(false),
	);
});

describe("isScheduleOutdated", () => {
	it("is true once the schedule was collected more than an hour ago", () => {
		const updatedAt = "2027-01-01T00:00:00Z";

		expect(isScheduleOutdated(updatedAt, now)).toBe(false);
		expect(isScheduleOutdated(updatedAt, now + hour)).toBe(false);
		expect(isScheduleOutdated(updatedAt, now + hour + 1)).toBe(true);
	});

	it("reads long fractions of a second", () => {
		expect(isScheduleOutdated("2027-01-01T00:00:00.123456789Z", now + 2 * hour)).toBe(true);
	});

	it("doesn't trust a schedule that can't say when it was collected", () => {
		expect(isScheduleOutdated(undefined, now)).toBe(true);
	});
});

describe("a confirmed time", () => {
	const launch = makeLaunch(confirmed("2027-01-10T12:00:00Z"));
	const time = Date.parse("2027-01-10T12:00:00Z");

	it("comes from liftoff_at", () => {
		expect(liftoffTime(launch)).toBe(time);
	});

	it.each([
		["on hold", { status: status.hold }],
		["to be confirmed", { status: status.tbc }],
		["without a status", { status: null }],
		["only to the day", { net_precision: precision.day }],
		["without a precision", { net_precision: null }],
		["without liftoff_at", { liftoff_at: null }],
	])("is never made from net or a window for a launch %s", (_, change) => {
		const row = { ...launch, window_start: launch.net, window_end: launch.net, ...change };

		expect(liftoffTime(row)).toBeUndefined();
		expect(launchWindow(row)).toBeUndefined();
	});

	it("has a window only when both bounds hold it", () => {
		const bounds = (window_start: string | null, window_end: string | null) =>
			launchWindow({ ...launch, window_start, window_end });

		expect(bounds(launch.net, launch.net)).toEqual({ start: time, end: time });
		expect(bounds("2027-01-10T11:00:00Z", "2027-01-10T13:00:00Z")).toEqual({
			start: time - hour,
			end: time + hour,
		});
		expect(bounds("2027-01-10T11:00:00Z", null)).toBeUndefined();
		expect(bounds("2027-01-10T13:00:00Z", "2027-01-10T14:00:00Z")).toBeUndefined();
	});

	it("has passed once it goes by, including after the schedule stops confirming it", () => {
		expect(hasPassed(launch, time - 1)).toBe(false);
		expect(hasPassed(launch, time)).toBe(true);
		expect(hasPassed({ ...launch, liftoff_at: null }, time)).toBe(true);
		// A hold or an estimate going by says nothing of the kind.
		expect(hasPassed({ ...launch, liftoff_at: null, status: status.hold }, time)).toBe(false);
	});
});

describe("a coarse date", () => {
	const dated = (id: number | null, net: string) =>
		makeLaunch({ net, net_precision: id === null ? null : { id, name: "", abbrev: "" } });

	it.each([
		[0, "2027-01-07T23:49:00Z", "Thu, Jan 7", "2027-01-08T12:00:00.000Z"],
		[2, "2027-01-16T14:00:00Z", "Sat, Jan 16", "2027-01-17T12:00:00.000Z"],
		[5, "2027-01-29T00:00:00Z", "Fri, Jan 29", "2027-01-30T12:00:00.000Z"],
		[6, "2027-01-10T00:00:00Z", "Week of Jan 4", "2027-01-11T12:00:00.000Z"],
		[7, "2027-03-31T00:00:00Z", "Mar 2027", "2027-04-01T12:00:00.000Z"],
		[8, "2027-01-31T00:00:00Z", "Q1 2027", "2027-04-01T12:00:00.000Z"],
		[11, "2027-10-31T00:00:00Z", "Q4 2027", "2028-01-01T12:00:00.000Z"],
		[12, "2027-06-30T00:00:00Z", "H1 2027", "2027-07-01T12:00:00.000Z"],
		[14, "2027-12-31T00:00:00Z", "2027", "2028-01-01T12:00:00.000Z"],
	])("is cut to precision %i", (id, net, shown, over) => {
		expect(coarseDate(dated(id, net))).toBe(shown);
		expect(new Date(periodEnd(dated(id, net))!).toISOString()).toBe(over);
	});

	it.each([null, 15, 99])("is unknown for precision %p", (id) => {
		const launch = dated(id, "2027-01-31T00:00:00Z");

		expect(coarseDate(launch)).toBe("Date TBD");
		expect(periodEnd(launch)).toBeUndefined();
		expect(isOver(launch, now + 365 * 24 * hour)).toBe(false);
	});

	it("lasts until the whole period is over everywhere", () => {
		const launch = dated(7, "2027-01-31T00:00:00Z");

		expect(isOver(launch, Date.parse("2027-02-01T11:59:00Z"))).toBe(false);
		expect(isOver(launch, Date.parse("2027-02-01T12:00:00Z"))).toBe(true);
	});
});

describe("launch text", () => {
	it("says the status in words, and nothing it doesn't know", () => {
		const label = (value: Launch["status"]) => statusLabel(makeLaunch({ status: value }));

		expect([status.go, status.tbd, status.hold, status.tbc].map(label)).toEqual([
			"Go for launch",
			"To be determined",
			"On hold",
			"To be confirmed",
		]);
		expect(label({ id: 77, name: "Something new", abbrev: "New" })).toBe("Status unknown");
		expect(label(null)).toBe("Status unknown");
	});

	it("uses the mission, or else the name without the vehicle", () => {
		const name = "Falcon 9 | Crew-12";

		expect(launchTitle(makeLaunch({ name, mission: " Crew-12 " }))).toBe("Crew-12");
		expect(launchTitle(makeLaunch({ name }))).toBe("Crew-12");
		expect(launchTitle(makeLaunch({ name, vehicle: null }))).toBe(name);
	});

	it("joins the parts that exist", () => {
		expect(launchSubtitle(makeLaunch())).toBe("Falcon 9 · SpaceX");
		expect(launchSubtitle(makeLaunch({ vehicle: null, provider: null }))).toBe("Vehicle TBD");
		expect(launchSite(makeLaunch())).toBe("SLC-40, Cape Canaveral SFS, FL, USA");
		expect(launchSite(makeLaunch({ pad: null, location: null }))).toBeUndefined();
	});

	it("shows a variant with its rocket's picture", () => {
		expect(rocketImage("Falcon 9 Block 5")).toBe(rocketImage("Falcon 9"));
		expect(rocketImage("Firefly Alpha Block 2")).toBe(rocketImage("Alpha"));
		expect(rocketImage("Falcon 90")).toBe(rocketImage(null));
	});
});

describe("the list", () => {
	const passed = makeLaunch({ id: uuid(1), ...confirmed("2026-12-31T00:00:00Z") });
	const month = makeLaunch({ id: uuid(2), net: "2027-01-31T00:00:00Z" });
	const later = makeLaunch({ id: uuid(3), ...confirmed("2027-02-01T00:00:00Z") });
	const hold = makeLaunch({
		id: uuid(4),
		status: status.hold,
		net_precision: precision.minute,
		net: "2027-01-02T00:00:00Z",
	});

	it("is soonest first, and no longer than 25", () => {
		const many = Array.from({ length: 30 }, (_, i) =>
			makeLaunch({ id: uuid(i), net: `2027-02-${String(28 - (i % 28)).padStart(2, "0")}T00:00:00Z` }),
		);

		expect(scheduledLaunches(many)).toHaveLength(25);
		expect(scheduledLaunches([later, month, passed])).toEqual([passed, month, later]);
	});

	it("features the earliest still to come", () => {
		expect(nextLaunch([later, month, passed, hold], now)).toBe(hold);
		expect(nextLaunch([later, month, passed], now)).toBe(month);
		expect(nextLaunch([passed], now)).toBeUndefined();
	});

	it("places only confirmed launches before a time", () => {
		const night = [
			makeLaunch({ id: uuid(5), ...confirmed("2027-01-01T03:00:00Z"), name: "Second" }),
			makeLaunch({ id: uuid(6), ...confirmed("2027-01-01T01:00:00Z"), name: "First" }),
			makeLaunch({ id: uuid(7), ...confirmed("2027-01-01T12:00:00Z"), name: "Too late" }),
			makeLaunch({ id: uuid(8), ...confirmed("2026-12-31T23:00:00Z"), name: "Gone" }),
			{ ...hold, net: "2027-01-01T02:00:00Z", name: "Held" },
		];

		expect(launchesBefore(night, now + 12 * hour, now).map(({ name }) => name)).toEqual(["First", "Second"]);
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
