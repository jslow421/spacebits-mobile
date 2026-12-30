/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import { formatAge, formatDayAndTime, formatUtc, formatWhole, launchDay, launchTime } from "@/lib/format";
import { getLocalNight } from "@/lib/night";
import { liftoffTime, launchesBefore } from "@/lib/launches";

import { confirmed, makeLaunch, status } from "./helpers/fixtures";

const spaced = (text: string) => text.replace(/\s/g, " ");

describe("format", () => {
	it("formats UTC on a 24 hour clock", () => {
		expect(formatUtc(Date.parse("2027-01-05T00:07Z"))).toMatch(/Jan 5.*00:07 UTC/);
	});

	it("rounds to whole numbers with separators", () => {
		expect(formatWhole(1234567.8)).toBe("1,234,568");
	});

	it("says how long ago in hours, then days", () => {
		const hour = 60 * 60_000;
		expect(formatAge(hour + 1)).toBe("1 hour ago");
		expect(formatAge(3 * hour)).toBe("3 hours ago");
		expect(formatAge(50 * hour)).toBe("2 days ago");
	});

	it("shows a confirmed time in the phone's time zone", () => {
		const launch = makeLaunch(confirmed("2027-01-10T00:30:00Z"));

		expect(launchDay(launch)).toBe("Sat, Jan 9");
		expect(spaced(launchTime(launch))).toBe("6:30 PM");
	});

	it("keeps a date without a confirmed time in UTC, with no time of day", () => {
		// Midnight UTC is the evening before here, which must not move the month.
		const month = makeLaunch({ net: "2027-02-01T00:00:00Z" });
		const hold = makeLaunch({ ...confirmed("2027-02-01T00:00:00Z"), status: status.hold, liftoff_at: null });

		expect(launchDay(month)).toBe("Feb 2027");
		// A day says that it's in UTC, as it may not be the day here.
		expect(launchDay(hold)).toBe("Mon, Feb 1 UTC");
		expect(launchTime(month)).toBe("Time TBD");
		expect(launchTime(hold)).toBe("Time TBD");
	});
});

describe("across a change to daylight saving", () => {
	// Clocks in Chicago go from 2:00 to 3:00 on March 14, 2027.
	const before = "2027-03-14T07:30:00Z";
	const after = "2027-03-14T08:30:00Z";

	it("shows the local time on either side", () => {
		expect(spaced(formatDayAndTime(Date.parse(before)))).toBe("Sun, Mar 14, 1:30 AM CST");
		expect(spaced(formatDayAndTime(Date.parse(after)))).toBe("Sun, Mar 14, 3:30 AM CDT");
	});

	it("places launches in the shorter night by the instant", () => {
		const now = Date.parse("2027-03-14T00:00:00Z");
		const night = getLocalNight(now);
		const rows = [before, after, "2027-03-14T10:59:00Z", "2027-03-14T11:00:00Z"].map((time) =>
			makeLaunch(confirmed(time)),
		);

		expect(night.end).toBe(Date.parse("2027-03-14T11:00:00Z"));
		expect(launchesBefore(rows, night.end, now).map(liftoffTime)).toEqual(rows.slice(0, 3).map(liftoffTime));
	});
});
