/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import * as WebBrowser from "expo-web-browser";

import { launchesFeed } from "@/api/feeds";
import type { LaunchResult } from "@/api/models";
import { isOutdated, launchOutcome } from "@/lib/launch-results";
import { restartReminders } from "@/reminders/store";

import { confirmed, jsonResponse, makeLaunch, schedule, uuid } from "./helpers/fixtures";

const makeResult = (overrides: Partial<LaunchResult> = {}): LaunchResult => ({
	id: "a",
	name: "Falcon 9 Block 5 | Starlink Group 12-1",
	mission: "Starlink Group 12-1",
	launched_at: "2026-12-20T12:00:00Z",
	outcome: "success",
	provider: "SpaceX",
	vehicle: "Falcon 9",
	pad: "SLC-40",
	location: "Cape Canaveral SFS, FL, USA",
	orbit: "Low Earth Orbit",
	mission_description: "A batch of Starlink satellites.",
	failure_reason: null,
	...overrides,
});

// The feeds are shared between tests, so move past their stale time to make each one load afresh.
let clock = Date.parse("2026-12-25T12:00:00Z");

const respondWith = (results: LaunchResult[], updatedAt = new Date(clock).toISOString()) => {
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		String(url).endsWith("/launch-results")
			? jsonResponse({ updated_at: updatedAt, launches: results })
			: jsonResponse(schedule([makeLaunch(confirmed("2020-01-05T12:00:00Z"))])),
	);
};

const open = () => renderRouter("./src/app", { initialUrl: "/launches/results" });

beforeEach(() => {
	clock += 60 * 60_000;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	respondWith([makeResult()]);
});

afterEach(() => jest.restoreAllMocks());

describe("launch results screen", () => {
	// First, while the shared feed holds nothing.
	it("says when the results are unavailable, then loads them on retry", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		globalThis.fetch = jest.fn(async () => jsonResponse({ message: "Not collected yet" }, 503));

		await open();
		expect(await screen.findByText("The results list is unavailable right now.")).toBeOnTheScreen();

		respondWith([makeResult()]);
		await fireEvent.press(screen.getByText("Try again"));
		expect(await screen.findByText("Starlink Group 12-1")).toBeOnTheScreen();
	});

	it("shows how each launch went", async () => {
		respondWith([
			makeResult({ id: "1", mission: "Crew-12" }),
			makeResult({ id: "2", outcome: "partial_failure" }),
			makeResult({ id: "3", outcome: "failure", failure_reason: "The second stage shut down early." }),
			makeResult({ id: "4", outcome: "in_flight" }),
			makeResult({ id: "5", outcome: "unconfirmed" }),
			makeResult({ id: "6", outcome: "something_new", mission: null, name: "Electron | Unnamed" }),
		]);

		await open();

		expect(await screen.findByText("Crew-12")).toBeOnTheScreen();
		expect(screen.getByText("Success")).toBeOnTheScreen();
		expect(screen.getByText("Partial failure")).toBeOnTheScreen();
		expect(screen.getByText("Failure")).toBeOnTheScreen();
		expect(screen.getByText("Reason: The second stage shut down early.")).toBeOnTheScreen();
		expect(screen.getByText("In flight")).toBeOnTheScreen();
		expect(screen.getAllByText("Awaiting result")).toHaveLength(2);
		expect(screen.getByText("Electron | Unnamed")).toBeOnTheScreen();
		expect(screen.getAllByText("Falcon 9 · SpaceX")).toHaveLength(6);
		expect(screen.getAllByText(/Dec 20, 2026/)).toHaveLength(6);
	});

	it("gives the date where the person is", async () => {
		respondWith([makeResult({ launched_at: "2026-12-20T02:00:00Z" })]);

		await open();

		expect(await screen.findByText("Sat, Dec 19, 2026")).toBeOnTheScreen();
	});

	it("expands a launch to show its orbit, site and mission", async () => {
		await open();
		const row = await screen.findByRole("button", { name: /Starlink Group 12-1/ });
		expect(row).toBeCollapsed();
		expect(screen.queryByText("Low Earth Orbit")).not.toBeOnTheScreen();

		await fireEvent.press(row);

		expect(row).toBeExpanded();
		expect(screen.getByText("Low Earth Orbit")).toBeOnTheScreen();
		expect(screen.getByText("SLC-40, Cape Canaveral SFS, FL, USA")).toBeOnTheScreen();
		expect(screen.getByText("A batch of Starlink satellites.")).toBeOnTheScreen();

		await fireEvent.press(row);

		expect(row).toBeCollapsed();
		expect(screen.queryByText("Low Earth Orbit")).not.toBeOnTheScreen();
	});

	it("offers nothing to expand without more to show", async () => {
		respondWith([
			makeResult({
				provider: null,
				vehicle: null,
				pad: null,
				location: null,
				orbit: null,
				mission_description: null,
			}),
		]);

		await open();

		expect(await screen.findByText("Starlink Group 12-1")).toBeOnTheScreen();
		expect(screen.queryByText("Show details")).not.toBeOnTheScreen();
	});

	it("says when the results were updated", async () => {
		respondWith([makeResult()], new Date(clock - 60 * 60_000).toISOString());

		await open();

		expect(await screen.findByText(/^Updated .*Dec 2\d.*C[SD]T\. Dates are in your time zone\./)).toBeOnTheScreen();
		expect(screen.queryByText(/Newer results may be missing/)).not.toBeOnTheScreen();
	});

	it("flags results that are old", async () => {
		respondWith([makeResult()], new Date(clock - 4 * 60 * 60_000).toISOString());

		await open();

		expect(await screen.findByText(/^Last updated .*Newer results may be missing\.$/)).toBeOnTheScreen();
		expect(screen.queryByText(/^Updated /)).not.toBeOnTheScreen();
	});

	it("says when there are no results", async () => {
		respondWith([]);

		await open();

		expect(await screen.findByText("There are no launch results yet.")).toBeOnTheScreen();
	});

	it("credits the source", async () => {
		const browse = jest.spyOn(WebBrowser, "openBrowserAsync").mockImplementation(jest.fn());

		await open();
		await fireEvent.press(await screen.findByText("Data from The Space Devs"));

		expect(browse).toHaveBeenCalledWith("https://thespacedevs.com");
	});
});

describe("the way to launch results", () => {
	it.each([
		["the launches list", "/launches"],
		["a launch whose time has passed", `/launches/${uuid(1)}`],
	])("leads from %s", async (_, initialUrl) => {
		await renderRouter("./src/app", { initialUrl });

		await fireEvent.press(await screen.findByText("Launch results"));
		await act(() => jest.advanceTimersByTimeAsync(0));

		expect(screen).toHavePathname("/launches/results");
		expect(await screen.findByText("Data from The Space Devs")).toBeOnTheScreen();
	});
});

describe("a launch that has left the schedule", () => {
	const hour = 60 * 60_000;
	const follow = (time: number) =>
		AsyncStorage.setItem(
			"spacebits.launch-reminders.v2",
			JSON.stringify([
				{ id: uuid(999), title: "Crew-12", anchor: { time, kind: "liftoff" }, seenAt: clock - hour },
			]),
		);

	beforeEach(async () => {
		restartReminders();
		await AsyncStorage.clear();
	});

	it("points to the results, whether or not the schedule can be refreshed", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(999)}` });

		expect(await screen.findByText("This launch is no longer on the schedule.")).toBeOnTheScreen();
		expect(screen.getByText("Launch results")).toBeOnTheScreen();

		globalThis.fetch = jest.fn(async () => jsonResponse({}, 500));
		await act(() => launchesFeed.refresh());

		expect(screen.getByText("This launch isn’t in the last update.")).toBeOnTheScreen();
		expect(screen.getByText("Launch results")).toBeOnTheScreen();
	});

	it("points a followed launch to the results once its time has passed", async () => {
		await follow(clock - hour);

		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(999)}` });

		expect(await screen.findByText(/isn’t in the current schedule/)).toBeOnTheScreen();
		expect(screen.getByText("Launch results")).toBeOnTheScreen();
	});

	it("offers no results for a followed launch still to come", async () => {
		await follow(clock + 24 * hour);

		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(999)}` });

		expect(await screen.findByText(/isn’t in the current schedule/)).toBeOnTheScreen();
		expect(screen.queryByText("Launch results")).not.toBeOnTheScreen();
	});
});

describe("launch result helpers", () => {
	it("does not take an unknown outcome for a result", () => {
		for (const value of ["unconfirmed", "scrubbed", "toString"]) {
			expect(launchOutcome(value).label).toBe("Awaiting result");
		}
	});

	it("calls results old only after three hours", () => {
		const now = Date.parse("2026-12-25T12:00:00Z");

		expect(isOutdated(Date.parse("2026-12-25T09:00:00Z"), now)).toBe(false);
		expect(isOutdated(Date.parse("2026-12-25T08:59:59Z"), now)).toBe(true);
	});
});
