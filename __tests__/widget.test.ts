/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import { widgetProps, widgetTimeline } from "@/lib/widget";

import { confirmed, makeLaunch, precision, status, uuid } from "./helpers/fixtures";

const hour = 60 * 60_000;
const now = Date.parse("2027-01-08T18:00:00Z");
const updated = "2027-01-08T17:50:00Z";
const spaced = (text: string) => text.replace(/\s/g, " ");

const exact = makeLaunch({ id: uuid(1), name: "Crew-12", ...confirmed("2027-01-10T00:30:00Z") });
const held = makeLaunch({
	id: uuid(2),
	name: "Europa",
	status: status.hold,
	net_precision: precision.minute,
	net: "2027-01-12T15:00:00Z",
});
const month = makeLaunch({ id: uuid(3), name: "Transporter", net: "2027-01-31T00:00:00Z" });

describe("widgetProps", () => {
	it("gives a confirmed liftoff in the phone's time zone, with the date it falls on there", () => {
		const props = widgetProps([exact], updated, now);

		expect(props).toMatchObject({
			title: "Crew-12",
			subtitle: "Falcon 9 · SpaceX",
			label: "Go for launch",
			date: "Sat, Jan 9",
			url: `spacebits://launches/${uuid(1)}`,
			footer: "Data by The Space Devs",
		});
		expect(spaced(props.time)).toBe("6:30 PM CST");
	});

	it("says why there's no time, and gives only as much of the date as is known", () => {
		expect(widgetProps([held], updated, now)).toMatchObject({
			label: "On hold",
			date: "Tue, Jan 12 UTC",
			time: "Time TBD",
		});
		expect(widgetProps([month], updated, now)).toMatchObject({
			label: "To be determined",
			date: "Jan 2027",
			time: "Time TBD",
		});
	});

	it("owns up to a schedule over an hour old, without losing the status", () => {
		const later = Date.parse(updated) + hour + 1;

		expect(widgetProps([exact], updated, later).label).toBe("Go for launch · old data");
		expect(widgetProps([held], updated, later).label).toBe("On hold · old data");
	});

	it("says when the schedule was collected, for a widget that can't change by itself", () => {
		const { footer } = widgetProps([exact], updated, now, { isStamped: true });

		expect(spaced(footer)).toBe("The Space Devs · as of Jan 8, 11:50 AM");
	});

	it("picks the next launch still to come", () => {
		const flown = makeLaunch({ id: uuid(4), ...confirmed("2027-01-08T17:00:00Z") });

		expect(widgetProps([month, held, flown, exact], updated, now).title).toBe("Crew-12");
	});

	it("tells an empty schedule from a used up one", () => {
		const empty = {
			title: "Next launch",
			subtitle: "",
			label: "",
			time: "",
			url: "spacebits://launches",
			footer: "Data by The Space Devs",
		};

		expect(widgetProps([], updated, now)).toEqual({ ...empty, date: "No upcoming launches listed" });
		expect(widgetProps([], updated, now + 2 * hour).date).toBe("Open SpaceBits for the latest schedule");
		expect(widgetProps([exact], updated, Date.parse("2027-02-10T00:00:00Z"))).toEqual({
			...empty,
			date: "Open SpaceBits for the latest schedule",
		});
	});
});

describe("widgetTimeline", () => {
	const summary = (launches: Parameters<typeof widgetTimeline>[0]) =>
		widgetTimeline(launches, updated, now).map(({ date, props }) => [date.toISOString(), props.title, props.label]);

	it("goes out of date, then moves on as each time and date passes", () => {
		expect(summary([held, exact, month])).toEqual([
			["2027-01-08T18:00:00.000Z", "Crew-12", "Go for launch"],
			["2027-01-08T18:50:00.001Z", "Crew-12", "Go for launch · old data"],
			["2027-01-10T00:30:00.000Z", "Europa", "On hold · old data"],
			// A hold lasts to the end of its date everywhere, whatever time it had.
			["2027-01-13T12:00:00.000Z", "Transporter", "To be determined · old data"],
			["2027-02-01T12:00:00.000Z", "Next launch", ""],
		]);
	});

	it("ends by asking for the app once the schedule is used up", () => {
		const entries = widgetTimeline([exact], updated, now);

		expect(entries.at(-1)!.props).toMatchObject({
			url: "spacebits://launches",
			date: "Open SpaceBits for the latest schedule",
		});
		expect(entries.at(-1)!.date.getTime()).toBe(Date.parse(exact.liftoff_at!));
		expect(widgetTimeline([exact], updated, Date.parse(exact.liftoff_at!) + hour)).toHaveLength(1);
	});
});
