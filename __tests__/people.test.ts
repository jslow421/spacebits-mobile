import type { Person } from "@/api/models";
import { byStation, daysOnFlight, formatDays, personDetails } from "@/lib/people";

const now = Date.parse("2026-12-25T12:00:00Z");
const bare = { name: "Jessica Watkins", craft: "ISS" };
// Non-breaking spaces only matter for wrapping.
const details = (person: Person) => personDetails(person, now).map((line) => line.replace(/\s/g, " "));

describe("byStation", () => {
	it("keeps the feed's order and lists the unplaced last", () => {
		const people = [
			{ name: "A", craft: "Unknown" },
			{ name: "B", craft: "ISS" },
			{ name: "C", craft: "Tiangong" },
			{ name: "D", craft: "ISS" },
		];

		expect(byStation(people).map(({ name, people: crew }) => [name, crew.map((person) => person.name)])).toEqual([
			["ISS", ["B", "D"]],
			["Tiangong", ["C"]],
			["Elsewhere in orbit", ["A"]],
		]);
	});

	it("has no stations without people", () => {
		expect(byStation([])).toEqual([]);
	});
});

describe("daysOnFlight", () => {
	it.each([
		["2026-12-25T12:00:00Z", 0],
		["2026-12-24T12:00:01Z", 0],
		["2026-12-24T12:00:00Z", 1],
		["2026-10-01T15:10:06Z", 84],
	])("counts whole days since %s", (launched_at, days) => {
		expect(daysOnFlight({ ...bare, launched_at }, now)).toBe(days);
	});

	it.each([undefined, "", "soon", "2026-12-25T12:00:01Z"])("gives nothing for %s", (launched_at) => {
		expect(daysOnFlight({ ...bare, launched_at }, now)).toBeUndefined();
	});
});

describe("formatDays", () => {
	it("handles one day and large totals", () => {
		expect([0, 1, 2, 1111].map(formatDays)).toEqual(["0 days", "1 day", "2 days", "1,111 days"]);
	});
});

describe("personDetails", () => {
	it("says who they are and how long they have been up", () => {
		const person = {
			...bare,
			agency: "NASA",
			nationality: "American",
			days_in_space: 255,
			launched_at: "2026-10-01T15:10:06Z",
		};

		expect(details(person)).toEqual(["NASA · American", "This flight: 84 days · Career: 255 days"]);
	});

	it("never gives a career shorter than the current flight", () => {
		const person = { ...bare, days_in_space: 83, launched_at: "2026-10-01T11:00:00Z" };

		expect(details(person)).toEqual(["This flight: 85 days · Career: 85 days"]);
	});

	it("only lets the time line wrap between its two figures", () => {
		const [line] = personDetails({ ...bare, days_in_space: 255, launched_at: "2026-10-01T15:10:06Z" }, now);

		expect(line.split(" ")).toEqual(["This\u00a0flight:\u00a084\u00a0days\u00a0·", "Career:\u00a0255\u00a0days"]);
	});

	it("is empty for a person with only a name and station", () => {
		expect(details(bare)).toEqual([]);
	});

	it.each([
		[{ agency: "NASA" }, "NASA"],
		[{ nationality: "American" }, "American"],
		[{ days_in_space: 0 }, "Career: 0 days"],
		[{ launched_at: "2026-12-24T12:00:00Z" }, "This flight: 1 day"],
	])("leaves no separator around %o", (fields, line) => {
		expect(details({ ...bare, ...fields })).toEqual([line]);
	});
});
