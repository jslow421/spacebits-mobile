import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { launchesFeed } from "@/api/feeds";

import { jsonResponse, makeLaunch, schedule } from "./helpers/fixtures";

describe("launches screen without a connection", () => {
	it("explains the failure and loads on retry", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		// Native tabs mount every tab, so answer by path rather than by call order.
		let online = false;
		globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
			if (!String(url).endsWith("/upcoming-launches"))
				return jsonResponse({ data: { near_earth_objects: [] }, people: [] });
			if (!online) throw new Error("offline");
			return jsonResponse(schedule([makeLaunch({ name: "Crew-12" })]));
		});

		await renderRouter("./src/app", { initialUrl: "/launches" });
		expect(
			await screen.findByText("You appear to be offline, so the launch schedule can’t be loaded."),
		).toBeOnTheScreen();

		online = true;
		await fireEvent.press(screen.getByText("Try again"));
		expect(await screen.findByText("Crew-12")).toBeOnTheScreen();
	});
});

describe("launches screen while the schedule is unavailable", () => {
	afterEach(() => jest.restoreAllMocks());

	it("keeps the last schedule, waits out the minute a 503 asks for, then retries", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		let status = 503;
		globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
			if (!String(url).endsWith("/upcoming-launches"))
				return jsonResponse({ data: { near_earth_objects: [] }, people: [] });
			return jsonResponse(schedule([makeLaunch({ name: "Crew-13" })]), status);
		});
		const requests = () =>
			jest.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/upcoming-launches")).length;

		// The schedule loaded by the test above is still in memory.
		await renderRouter("./src/app", { initialUrl: "/launches" });
		jest.setSystemTime(Date.now() + 10 * 60_000);
		await act(() => launchesFeed.refresh());
		const asked = requests();

		expect(screen.getByText("Couldn’t refresh the launch schedule. Showing the last update.")).toBeOnTheScreen();
		expect(screen.getByText("Crew-12")).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Try again in a minute" })).toBeDisabled();
		await act(() => launchesFeed.refresh());
		expect(requests()).toBe(asked);

		status = 200;
		await act(() => jest.advanceTimersByTimeAsync(58_000));
		expect(screen.getByRole("button", { name: "Try again in a minute" })).toBeDisabled();
		// The open screen asks again by itself once the delay is up.
		await act(() => jest.advanceTimersByTimeAsync(2_000));

		expect(screen.getByText("Crew-13")).toBeOnTheScreen();
	});
});
