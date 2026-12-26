import { renderRouter, screen, within } from "expo-router/testing-library";

import { jsonResponse } from "./helpers/fixtures";

// The feed is shared between tests, so move past its stale time to make each one load afresh.
let clock = Date.parse("2026-12-25T12:00:00Z");

const respondWith = (people: unknown[]) => {
	// Native tabs mount every tab, so answer by path.
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		jsonResponse(String(url).endsWith("/people") ? { people } : {}),
	);
};

beforeEach(() => {
	clock += 60 * 60_000;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
});

afterEach(() => jest.restoreAllMocks());

describe("people screen", () => {
	it("groups the crew by station and describes each person in one element", async () => {
		respondWith([
			{ name: "Test Astronaut", craft: "Unknown" },
			{
				name: "Jessica Watkins",
				craft: "ISS",
				agency: "NASA",
				nationality: "American",
				days_in_space: 255,
				launched_at: "2026-10-01T15:10:06Z",
			},
			{ name: "Wu Yi", craft: "Tiangong", agency: "CNSA", nationality: "Chinese", days_in_space: 1 },
		]);

		await renderRouter("./src/app", { initialUrl: "/people" });

		expect(await screen.findByText("3 people are in space right now.")).toBeOnTheScreen();
		// The other tabs are mounted too, with headings of their own.
		const headings = screen.getAllByRole("header", { name: /^(ISS|Tiangong|Elsewhere in orbit)$/ });
		expect(headings.map((header) => header.props.children)).toEqual(["ISS", "Tiangong", "Elsewhere in orbit"]);
		const watkins = screen.getByLabelText(
			"Jessica Watkins, NASA, American, This flight: 84 days, Career: 255 days",
		);
		expect(watkins.props.accessible).toBe(true);
		expect(within(watkins).getByText("This flight: 84 days · Career: 255 days")).toBeOnTheScreen();
		expect(screen.getByLabelText("Wu Yi, CNSA, Chinese, Career: 1 day").props.accessible).toBe(true);
	});

	it("shows only names with data that has no details", async () => {
		respondWith([{ name: "Jessica Watkins", craft: "ISS" }]);

		await renderRouter("./src/app", { initialUrl: "/people" });

		expect(await screen.findByText("1 person is in space right now.")).toBeOnTheScreen();
		const row = screen.getByLabelText("Jessica Watkins");
		expect(row.props.accessible).toBe(true);
		expect(within(row).queryByText(/undefined|NaN|·|days?\b|Career|This flight/)).not.toBeOnTheScreen();
	});
});
