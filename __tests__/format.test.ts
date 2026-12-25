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
		expect(launchTime(launch)).toMatch(/^\d{1,2}:00\s[AP]M$/);
	});

	it("picks up a change of time zone", () => {
		const Original = Intl.DateTimeFormat;
		let timeZone = "UTC";
		const spy = jest.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
			return new Original(locales, { timeZone, ...options });
		} as typeof Intl.DateTimeFormat);
		const launch = makeLaunch({ t0: "2027-01-05T12:00Z" });

		expect(launchTime(launch)).toMatch(/^12:00\sPM$/);
		timeZone = "Asia/Tokyo";
		expect(launchTime(launch)).toMatch(/^9:00\sPM$/);
		spy.mockRestore();
	});

	it("shows the vague date when there is no exact time", () => {
		expect(launchDay(makeLaunch({ date_str: "Q1 2027" }))).toBe("Q1 2027");
		expect(launchDay(makeLaunch({ date_str: null }))).toBe("Date TBD");
		expect(launchTime(makeLaunch())).toBe("Time TBD");
	});
});
