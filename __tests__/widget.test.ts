/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import { dateOver, widgetProps, widgetTimeline } from "@/lib/widget";

import { makeLaunch } from "./helpers/fixtures";

const hour = 60 * 60_000;
const now = Date.parse("2027-01-08T18:00Z");
const at = (iso: string) => String(Date.parse(iso) / 1000);
const spaced = (text: string) => text.replace(/\s/g, " ");

const exact = makeLaunch({ id: 1, name: "Crew-12", t0: "2027-01-10T00:30Z", sort_date: at("2027-01-10T00:30Z") });
const windowOnly = makeLaunch({
	id: 2,
	name: "Europa",
	win_open: "2027-01-12T15:00Z",
	sort_date: at("2027-01-12T15:00Z"),
});
const dateOnly = makeLaunch({ id: 3, name: "Transporter", date_str: "Jan 20", sort_date: at("2027-01-20T00:00Z") });

describe("widgetProps", () => {
	it("gives a liftoff in the phone's time zone, with the date it falls on there", () => {
		const props = widgetProps([exact], now);

		expect(props).toMatchObject({
			title: "Crew-12",
			subtitle: "Falcon 9 · SpaceX",
			label: "",
			date: "Sat, Jan 9",
			url: "spacebits://launches/1",
		});
		expect(spaced(props.time)).toBe("6:30 PM CST");
	});

	it("says when the time is a window opening", () => {
		const props = widgetProps([windowOnly], now);

		expect(props).toMatchObject({ label: "Window opens", date: "Tue, Jan 12" });
		expect(spaced(props.time)).toBe("9:00 AM CST");
		expect(widgetProps([windowOnly], Date.parse("2027-01-12T15:00Z")).label).toBe("Window opened");
	});

	it("gives only the date when there's no time", () => {
		expect(widgetProps([dateOnly], now)).toMatchObject({ label: "", date: "Jan 20", time: "Time TBD" });
		expect(widgetProps([makeLaunch({ date_str: null })], now)).toMatchObject({ date: "Date TBD" });
	});

	it("picks the next launch still to come", () => {
		const flown = makeLaunch({ id: 4, t0: "2027-01-08T17:00Z", sort_date: at("2027-01-08T17:00Z") });
		const stale = makeLaunch({ id: 5, win_open: "2027-01-07T12:00Z", sort_date: at("2027-01-07T12:00Z") });

		expect(widgetProps([dateOnly, windowOnly, stale, flown, exact], now).title).toBe("Crew-12");
	});

	it("asks for the app to be opened when nothing listed is still to come", () => {
		for (const launches of [[], [exact]]) {
			expect(widgetProps(launches, Date.parse("2027-02-01T00:00Z"))).toEqual({
				title: "Next launch",
				subtitle: "",
				label: "",
				date: "Open SpaceBits for the latest schedule",
				time: "",
				url: "spacebits://launches",
			});
		}
	});
});

describe("dateOver", () => {
	const over = (date_str: string | null, sorted: string | null = "2027-01-08T00:00Z") => {
		const moment = dateOver(makeLaunch({ date_str, sort_date: sorted && at(sorted) }));
		return moment === undefined ? undefined : new Date(moment).toISOString();
	};

	it("is noon UTC the day after, when the date has ended in every time zone", () => {
		expect(over("Jan 09")).toBe("2027-01-10T12:00:00.000Z");
	});

	it("is the end of the period for a vaguer date, wherever in it the sort date falls", () => {
		for (const sorted of ["2027-01-01T00:00Z", "2027-01-31T23:59Z"]) {
			expect(over("Jan", sorted)).toBe("2027-02-01T12:00:00.000Z");
		}
		expect(over("Q1 2027")).toBe("2027-04-01T12:00:00.000Z");
		expect(over("Q4 2027")).toBe("2028-01-01T12:00:00.000Z");
		expect(over("2027")).toBe("2028-01-01T12:00:00.000Z");
		expect(over("February 2028")).toBe("2028-03-01T12:00:00.000Z");
	});

	it("takes the year nearest the sort date", () => {
		expect(over("Dec 31", "2026-12-31T00:00Z")).toBe("2027-01-01T12:00:00.000Z");
		expect(over("Jan 01", "2026-12-31T00:00Z")).toBe("2027-01-02T12:00:00.000Z");
		expect(over("Dec", "2027-01-01T00:00Z")).toBe("2027-01-01T12:00:00.000Z");
	});

	it("can't be told from a date it can't read, or without a year", () => {
		for (const date of [null, "", "TBD", "Mid 2027", "Q1"]) expect(over(date)).toBeUndefined();
		expect(over("Jan 09", null)).toBeUndefined();
	});

	it("leaves a launch with any time to its times", () => {
		expect(dateOver(exact)).toBeUndefined();
		expect(dateOver(windowOnly)).toBeUndefined();
		expect(dateOver({ ...dateOnly, win_close: "2027-01-20T12:00Z" })).toBeUndefined();
	});
});

describe("widgetTimeline", () => {
	const summary = (launches: Parameters<typeof widgetTimeline>[0]) =>
		widgetTimeline(launches, now).map(({ date, props }) => [date.toISOString(), props.title, props.label]);

	it("moves on as each listed time passes", () => {
		expect(summary([windowOnly, exact, dateOnly])).toEqual([
			["2027-01-08T18:00:00.000Z", "Crew-12", ""],
			["2027-01-10T00:30:00.000Z", "Europa", "Window opens"],
			["2027-01-12T15:00:00.000Z", "Europa", "Window opened"],
			// A window with no closing time is given a day.
			["2027-01-13T15:00:00.000Z", "Transporter", ""],
			["2027-01-21T12:00:00.000Z", "Next launch", ""],
		]);
	});

	it("drops a launch with only a date once the date is over", () => {
		const dated = makeLaunch({ id: 6, name: "Dated", date_str: "Jan 09", sort_date: at("2027-01-09T00:00Z") });
		const timed = makeLaunch({ id: 7, name: "Timed", t0: "2027-01-15T12:00Z", sort_date: at("2027-01-15T12:00Z") });

		expect(summary([dated, timed])).toEqual([
			["2027-01-08T18:00:00.000Z", "Dated", ""],
			["2027-01-10T12:00:00.000Z", "Timed", ""],
			["2027-01-15T12:00:00.000Z", "Next launch", ""],
		]);
		// As on Android, which only has what is true when it's written.
		expect(widgetProps([dated, timed], Date.parse("2027-03-01T00:00Z")).title).toBe("Next launch");
		expect(widgetProps([dated], Date.parse("2027-01-10T11:59Z")).title).toBe("Dated");
		expect(widgetProps([dated], Date.parse("2027-01-10T12:00Z")).date).toBe(
			"Open SpaceBits for the latest schedule",
		);
	});

	it("keeps a launch until its window closes", () => {
		const open = { ...windowOnly, win_close: "2027-01-12T17:00Z" };

		expect(summary([open])).toEqual([
			["2027-01-08T18:00:00.000Z", "Europa", "Window opens"],
			["2027-01-12T15:00:00.000Z", "Europa", "Window opened"],
			["2027-01-12T17:00:00.000Z", "Next launch", ""],
		]);
	});

	it("has one entry when nothing listed will change it", () => {
		const undated = makeLaunch({ name: "Someday", date_str: "TBD", sort_date: at("2027-01-09T00:00Z") });

		expect(summary([])).toEqual([["2027-01-08T18:00:00.000Z", "Next launch", ""]]);
		expect(summary([undated])).toHaveLength(1);
		// Passing a later launch's time changes nothing while an earlier one is still showing.
		expect(summary([undated, exact])).toHaveLength(1);
	});

	it("ends by asking for the app once the schedule is used up", () => {
		const entries = widgetTimeline([exact], now);

		expect(entries.map(({ props }) => props.url)).toEqual(["spacebits://launches/1", "spacebits://launches"]);
		expect(entries[1].date.getTime()).toBe(Date.parse(exact.t0!));
		expect(widgetTimeline([exact], Date.parse(exact.t0!) + hour)).toHaveLength(1);
	});
});
