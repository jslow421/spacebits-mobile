import { formatUtc, formatWhole, launchDay, launchTime } from "@/lib/format";

import { makeLaunch } from "./helpers/fixtures";

describe("format", () => {
	it("formats UTC on a 24 hour clock", () => {
		expect(formatUtc(Date.parse("2027-01-05T00:07Z"))).toMatch(/Jan 5.*00:07 UTC/);
	});

	it("rounds to whole numbers with separators", () => {
		expect(formatWhole(1234567.8)).toBe("1,234,568");
	});

	it("shows the day and time of an exact liftoff", () => {
		const launch = makeLaunch({ t0: "2027-01-05T12:00Z" });
		expect(launchDay(launch)).toBe("Tue, Jan 5");
		expect(launchTime(launch, 0)).toMatch(/^\d{1,2}:00\s[AP]M$/);
	});

	it("picks up a change of time zone", () => {
		const Original = Intl.DateTimeFormat;
		let timeZone = "UTC";
		const spy = jest.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
			return new Original(locales, { timeZone, ...options });
		} as typeof Intl.DateTimeFormat);
		const launch = makeLaunch({ t0: "2027-01-05T12:00Z" });

		expect(launchTime(launch, 0)).toMatch(/^12:00\sPM$/);
		timeZone = "Asia/Tokyo";
		expect(launchTime(launch, 0)).toMatch(/^9:00\sPM$/);
		spy.mockRestore();
	});

	it("shows the vague date when there is no exact time", () => {
		expect(launchDay(makeLaunch({ date_str: "Q1 2027" }))).toBe("Q1 2027");
		expect(launchDay(makeLaunch({ date_str: null }))).toBe("Date TBD");
		expect(launchTime(makeLaunch(), 0)).toBe("Time TBD");
	});

	it("shows the window opening, marked as such, when there is no liftoff time", () => {
		const launch = makeLaunch({ win_open: "2027-01-05T12:00Z" });
		const opens = Date.parse("2027-01-05T12:00Z");

		expect(launchDay(launch)).toBe("Tue, Jan 5");
		expect(launchTime(launch, opens - 1)).toMatch(/^Opens \d{1,2}:00\s[AP]M$/);
		expect(launchTime(launch, opens)).toMatch(/^Opened \d{1,2}:00\s[AP]M$/);
	});

	it("ignores a window that has only a date", () => {
		const launch = makeLaunch({ win_open: "2027-01-05" });

		expect(launchDay(launch)).toBe("Jan");
		expect(launchTime(launch, 0)).toBe("Time TBD");
	});
});
