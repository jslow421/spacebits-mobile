/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Platform } from "react-native";

import type { Feed } from "@/api/feed";
import { issFeed, launchesFeed, neoFeed, spaceWeatherFeed } from "@/api/feeds";
import type { Launch, NearEarthObject } from "@/api/models";
import { restartIss } from "@/iss/store";
import { timeSegments, utcMillis } from "@/lib/iss/feed";
import { searchPasses, type VisiblePass } from "@/lib/iss/passes";
import { restartReminders } from "@/reminders/store";

import {
	confirmed,
	jsonResponse,
	kpPeriod,
	kpSeries,
	makeLaunch,
	makeWeather,
	schedule,
	status,
	uuid,
} from "./helpers/fixtures";
import { chicago, end, feed, start } from "./helpers/iss";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const hour = 60 * 60_000;
const day = 24 * hour;
const patience = { timeout: 5_000 };
const key = "spacebits.iss-passes";

/** 20:00 on December 18 in Chicago, during the night that the pass at 05:05 belongs to. */
const evening = Date.parse("2026-12-19T02:00:00Z");
let clock = evening;

const launches = [
	makeLaunch({ id: uuid(1), name: "Crew-12", ...confirmed("2026-12-19T09:00:00Z") }),
	makeLaunch({ id: uuid(2), name: "Transporter-20", ...confirmed("2026-12-21T09:00:00Z") }),
];
const asteroid = (name: string, miles: string, hazardous = false): NearEarthObject => ({
	id: name,
	name,
	is_potentially_hazardous_asteroid: hazardous,
	close_approach_data: [{ orbiting_body: "Earth", miss_distance: { miles } }],
});

let responses: Record<"/iss" | "/space-weather" | "/upcoming-launches" | "/neo" | "/people", unknown>;

const respond = () => {
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
		const body = responses[new URL(String(url)).pathname as keyof typeof responses];
		return body instanceof Error ? Promise.reject(body) : jsonResponse(body);
	});
};
const requests = (path: string) => jest.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(path)).length;

let passes: VisiblePass[];

interface Saved {
	loadedAt?: number;
	saved?: VisiblePass[];
	validUntil?: number;
}

/** Saves a place, and passes worked out from the trajectory that the server holds. */
const save = ({ loadedAt, saved, validUntil = end }: Saved = {}) =>
	AsyncStorage.setItem(
		key,
		JSON.stringify({
			place: chicago,
			alertsOn: false,
			forecast: loadedAt !== undefined && {
				place: chicago,
				passes: saved ?? passes,
				trajectory: { generatedAt: utcMillis(feed.sourceGeneratedAtUtc), validFrom: start, validUntil },
				loadedAt,
			},
		}),
	);

/** A pass like a real one, at another time. */
const passAt = (time: number): VisiblePass => {
	const [{ start: rise, peak, end: set, limitedByCoverage }] = passes;
	const move = (point: VisiblePass["start"]) => ({ ...point, time: time + point.time - rise.time });
	return { start: move(rise), peak: move(peak), end: move(set), limitedByCoverage };
};

/** Every tab is mounted, so what this screen shows has to be looked for on it alone. */
function tonight() {
	let node = screen.getByText(/^Tonight is /);
	while (node.type !== "RCTScrollView") node = node.parent!;
	return { ...within(node), node };
}

async function open() {
	const router = await renderRouter("./src/app", { initialUrl: "/tonight" });
	await screen.findByText(/^Tonight is /);
	await act(async () => {});
	return router;
}

const shows = (text: string | RegExp) => waitFor(() => expect(tonight().getByText(text)).toBeOnTheScreen(), patience);

beforeAll(async () => {
	passes = await searchPasses(timeSegments(feed), chicago, start);
});

beforeEach(async () => {
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "log").mockImplementation(() => {});
	responses = {
		"/iss": feed,
		"/space-weather": makeWeather(kpSeries("2026-12-19T00:00:00Z", 8)),
		"/upcoming-launches": schedule(launches),
		"/neo": { data: { near_earth_objects: [asteroid("Far one", "5000000"), asteroid("Near one", "900000")] } },
		"/people": { people: [] },
	};
	respond();
	// The feeds are shared between tests. Loading them long ago makes each test's first look load them again.
	clock = evening - 30 * day;
	await Promise.all([issFeed, spaceWeatherFeed, launchesFeed, neoFeed].map((each) => each.refresh()));
	clock = evening;
	restartIss();
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	jest.mocked(fetch).mockClear();
});

afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("the home screen", () => {
	it("is where the app opens, with its four parts", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/" });
		await screen.findByText(/^Tonight is /);

		expect(router.getPathname()).toBe("/tonight");
		for (const heading of ["Next ISS pass", "Aurora outlook", "Launches before morning", "Closest asteroid"]) {
			expect(tonight().getByRole("header", { name: heading })).toBeOnTheScreen();
		}
		expect(tonight().getByText(/^Tonight is Fri, Dec 18, 6:00 PM CST to Sat, Dec 19, 6:00 AM CST/)).toBeTruthy();
	});

	it.each([
		["All launches", "/launches"],
		["All asteroids", "/asteroids"],
		["Set a viewing place", "/iss"],
	])("leads from “%s” to %s", async (label, path) => {
		const router = await open();

		await fireEvent.press(tonight().getByText(label));

		expect(router.getPathname()).toBe(path);
	});

	it("refreshes everything on a pull", async () => {
		await save({ loadedAt: evening - hour });
		await open();
		await shows("Crew-12");
		jest.mocked(fetch).mockClear();

		await act(() => tonight().node.props.refreshControl.props.onRefresh());

		for (const path of ["/iss", "/space-weather", "/upcoming-launches", "/neo"]) expect(requests(path)).toBe(1);
	});
});

describe("refreshing on the web", () => {
	beforeEach(() => jest.replaceProperty(Platform, "OS", "web"));

	it("has a button that reloads everything", async () => {
		await save({ loadedAt: evening - hour });
		await open();
		await shows("Crew-12");
		jest.mocked(fetch).mockClear();

		await fireEvent.press(tonight().getByRole("button", { name: "Refresh" }));

		for (const path of ["/iss", "/space-weather", "/upcoming-launches", "/neo"]) {
			await waitFor(() => expect(requests(path)).toBe(1));
		}
	});

	it("points to the button, not a pull", async () => {
		clock = end + hour;
		responses["/space-weather"] = makeWeather(kpSeries("2026-12-19T00:00:00Z", 8), {
			expiresAtUtc: "2026-12-19T01:00:00Z",
		});
		await save({ loadedAt: clock });

		await open();

		await shows(/doesn’t reach the current time, .*Press Refresh to check for a newer one/);
		await shows(/forecast has expired\. Press Refresh to check/);
		expect(tonight().queryByText(/Pull down/)).not.toBeOnTheScreen();
	});
});

it("refreshes by a pull elsewhere, with no button", async () => {
	clock = end + hour;
	await save({ loadedAt: clock });

	await open();

	await shows(/Pull down to check for a newer one/);
	expect(tonight().queryByRole("button", { name: "Refresh" })).not.toBeOnTheScreen();
});

describe("the ISS pass", () => {
	it("asks for a place, and downloads no trajectory until there is one", async () => {
		await open();

		await shows(/^Choose a viewing place/);
		expect(requests("/iss")).toBe(0);
		expect(requests("/upcoming-launches")).toBe(1);

		await act(() => tonight().node.props.refreshControl.props.onRefresh());

		expect(requests("/iss")).toBe(0);
		expect(requests("/upcoming-launches")).toBe(2);
	});

	it("calculates the passes for a saved place, then shows the next one", async () => {
		await save();

		await open();

		await shows("Tonight");
		expect(tonight().getByText("Sat, Dec 19, 5:05:45 AM CST")).toBeOnTheScreen();
		expect(tonight().getByText(/^Look [NESW]{1,2} first\. It peaks \d+° up/)).toBeOnTheScreen();
		expect(tonight().queryByText("No visible pass is left tonight.")).not.toBeOnTheScreen();
		expect(requests("/iss")).toBe(1);
	});

	it("says it is calculating until the passes are ready", async () => {
		await save();
		await renderRouter("./src/app", { initialUrl: "/tonight" });

		// The search works in batches between turns of the clock, and none has been taken yet.
		expect(tonight().getByText("Calculating passes…")).toBeOnTheScreen();

		await shows("Tonight");
		expect(tonight().queryByText("Calculating passes…")).not.toBeOnTheScreen();
	});

	it("uses passes saved recently without downloading the trajectory again", async () => {
		await save({ loadedAt: evening - 5 * hour });

		await open();

		await shows("Tonight");
		expect(requests("/iss")).toBe(0);
	});

	it("downloads it again once the saved passes have aged", async () => {
		await save({ loadedAt: evening - 7 * hour });

		await open();

		await shows("Tonight");
		await waitFor(() => expect(requests("/iss")).toBe(1));
	});

	it("says when a pass is under way", async () => {
		clock = passes[0].start.time + 20_000;
		await save({ loadedAt: clock });

		await open();

		await shows("Happening now");
		expect(
			tonight().getByText(/^It appeared in the [NESW]{1,2} and disappears in the [NESW]{1,2} at 5:06:\d\d AM\.$/),
		).toBeOnTheScreen();
		expect(tonight().queryByText(/first\. It peaks/)).not.toBeOnTheScreen();
	});

	it("says when the next pass is after tonight", async () => {
		await save({ loadedAt: evening, saved: [passAt(Date.parse("2026-12-20T00:30:00Z"))] });

		await open();

		await shows("Tomorrow evening");
		expect(tonight().getByText("No visible pass is left tonight.")).toBeOnTheScreen();
		expect(tonight().queryByText("Tonight")).not.toBeOnTheScreen();
	});

	it("names the day of a pass further off", async () => {
		await save({ loadedAt: evening, saved: [passAt(Date.parse("2026-12-23T00:30:00Z"))] });

		await open();

		await shows("Tuesday, December 22");
	});

	it("says when there are no visible passes", async () => {
		await save({ loadedAt: evening, saved: [] });

		await open();

		await shows(/^No visible passes through Sat, Dec 19/);
	});

	it("says when the trajectory no longer reaches the current time", async () => {
		clock = end + hour;
		await save({ loadedAt: clock });

		await open();

		await shows(/doesn’t reach the current time/);
		expect(tonight().queryByText(/^Look /)).not.toBeOnTheScreen();
		// A newer one is asked for, however recently the last arrived.
		await waitFor(() => expect(requests("/iss")).toBe(1));
	});

	it("warns of an old trajectory, and keeps the saved pass when a newer one can't be loaded", async () => {
		clock = evening + 5 * day;
		jest.spyOn(issFeed, "getState").mockReturnValue({ isLoading: false, failed: true });
		// As the saved trajectory would be five days on, still reaching past the present.
		await save({ loadedAt: evening, saved: [passAt(clock + hour)], validUntil: end + 10 * day });

		await open();

		await shows(/^Older NASA trajectory, 5 days old/);
		expect(tonight().getByText(/^Look /)).toBeOnTheScreen();
		expect(tonight().getByText("Couldn’t refresh the ISS trajectory. Showing the last update.")).toBeOnTheScreen();
	});
});

describe("the aurora outlook", () => {
	const weather = (series: ReturnType<typeof kpSeries>, expiresAtUtc?: string) => {
		responses["/space-weather"] = makeWeather(series, expiresAtUtc ? { expiresAtUtc } : {});
	};

	it("shows tonight's peak, and claims nothing about seeing it", async () => {
		const series = kpSeries("2026-12-19T00:00:00Z", 4);
		series[2] = kpPeriod(series[2].startsAtUtc, 5.33, "predicted", "G1");
		weather(series);

		clock = Date.parse("2026-12-18T21:00:00Z");

		await open();

		await shows("Peak tonight");
		expect(tonight().getByText("Kp 5.33")).toBeOnTheScreen();
		expect(tonight().getByText("G1")).toBeOnTheScreen();
		expect(tonight().getByText("Minor geomagnetic storm")).toBeOnTheScreen();
		expect(tonight().getByText(/^Predicted for Sat, Dec 19, 12:00 AM CST/)).toBeOnTheScreen();
		expect(tonight().getByText(/doesn’t say whether aurora can be seen from where you are/)).toBeOnTheScreen();
	});

	it("says when only the hours left are forecast", async () => {
		const series = kpSeries("2026-12-19T00:00:00Z", 4);
		series[0] = kpPeriod(series[0].startsAtUtc, 7, "observed", "G3");
		weather(series);
		clock = Date.parse("2026-12-19T04:00:00Z");

		await open();

		await shows("Peak for the rest of tonight");
		expect(tonight().getByText("Kp 2")).toBeOnTheScreen();
	});

	/** 01:00 on December 19 in Chicago. NOAA can leave a period that has ended marked as a forecast. */
	const oneInTheMorning = Date.parse("2026-12-19T07:00:00Z");
	const afterStorm = (count: number) => {
		const series = kpSeries("2026-12-19T00:00:00Z", count);
		series[1] = kpPeriod(series[1].startsAtUtc, 7, "estimated", "G3");
		weather(series);
		clock = oneInTheMorning;
	};

	it("leaves out a storm that has already ended", async () => {
		afterStorm(4);

		await open();

		await shows("Peak for the rest of tonight");
		expect(tonight().getByText("Kp 2")).toBeOnTheScreen();
		expect(tonight().queryByText("Kp 7")).not.toBeOnTheScreen();
		expect(tonight().queryByText("Peak tonight")).not.toBeOnTheScreen();
	});

	it("says when the forecast doesn't cover the rest of tonight", async () => {
		afterStorm(2);

		await open();

		await shows("NOAA’s forecast doesn’t cover the rest of tonight.");
		expect(tonight().queryByText(/^Kp \d/)).not.toBeOnTheScreen();
	});

	it("says when the forecast stops before morning", async () => {
		afterStorm(3);

		await open();

		await shows("Peak in the hours forecast");
		expect(tonight().getByText("The forecast doesn’t cover all of the rest of tonight.")).toBeOnTheScreen();
	});

	it("says before nightfall when the forecast covers only part of the night", async () => {
		weather(kpSeries("2026-12-19T00:00:00Z", 2));
		clock = Date.parse("2026-12-18T21:00:00Z");

		await open();

		await shows("Peak in the hours forecast");
		expect(tonight().getByText("The forecast covers only part of the night.")).toBeOnTheScreen();
	});

	it("says when the forecast doesn't reach tonight", async () => {
		weather(kpSeries("2026-12-22T00:00:00Z", 2));
		clock = Date.parse("2026-12-18T21:00:00Z");

		await open();

		await shows("NOAA’s forecast doesn’t cover tonight.");
	});

	it("drops a forecast that has expired", async () => {
		weather(kpSeries("2026-12-19T00:00:00Z", 4), "2026-12-19T01:00:00Z");

		await open();

		await shows(/forecast has expired/);
		expect(tonight().queryByText(/^Kp \d/)).not.toBeOnTheScreen();
	});

	it("says when there is no forecast", async () => {
		responses["/space-weather"] = { schemaVersion: 1, aurora: null, geomagnetic: null };

		await open();

		await shows("NOAA’s geomagnetic forecast is unavailable right now.");
	});
});

describe("launches before morning", () => {
	it("lists them, with the credit, and opens one", async () => {
		const router = await open();

		await shows("Crew-12");
		expect(tonight().queryByText("Transporter-20")).not.toBeOnTheScreen();
		expect(tonight().getByRole("link", { name: "Data from The Space Devs" })).toBeOnTheScreen();
		expect(tonight().getByText(/^Updated /)).toBeOnTheScreen();

		await fireEvent.press(tonight().getByText("Crew-12"));

		expect(router.getPathname()).toBe(`/launches/${uuid(1)}`);
		expect(await screen.findByText("Share launch")).toBeOnTheScreen();
	});

	it("warns when the schedule is out of date, and still lists it", async () => {
		responses["/upcoming-launches"] = schedule(launches, new Date(evening - 3 * hour).toISOString());

		await open();

		await shows("Last updated 3 hours ago. Launch times may have changed.");
		expect(tonight().getByText("Crew-12")).toBeOnTheScreen();
	});

	it("places no unconfirmed launch in the night, but shows the next one", async () => {
		const held: Launch[] = [
			makeLaunch({
				id: uuid(3),
				name: "Neutron",
				status: status.hold,
				net: "2026-12-19T09:00:00Z",
				net_precision: { id: 1, name: "Minute", abbrev: "MIN" },
				window_start: "2026-12-19T09:00:00Z",
				window_end: "2026-12-19T10:00:00Z",
			}),
		];
		responses["/upcoming-launches"] = schedule(held);

		await open();

		await shows(/^No launch has a confirmed time before Sat, Dec 19, 6:00 AM CST/);
		expect(tonight().getByText("Neutron")).toBeOnTheScreen();
		expect(tonight().getByText("Sat, Dec 19 UTC · Time TBD")).toBeOnTheScreen();
		expect(tonight().getByText("On hold")).toBeOnTheScreen();
	});

	it("doesn't offer a launch whose time has passed as the next one", async () => {
		const gone = makeLaunch({ id: uuid(4), name: "Gone", ...confirmed("2026-12-18T00:00:00Z") });
		responses["/upcoming-launches"] = schedule([gone, launches[1]]);

		await open();

		await shows("Transporter-20");
		expect(tonight().queryByText("Gone")).not.toBeOnTheScreen();
	});

	it("says when nothing is listed at all", async () => {
		responses["/upcoming-launches"] = schedule([]);

		await open();

		await shows("No upcoming launches are listed right now.");
	});
});

describe("the closest asteroid", () => {
	it("picks the nearest from the feed", async () => {
		await open();

		await shows("Near one");
		expect(tonight().getByText("Misses Earth by 900,000 mi")).toBeOnTheScreen();
		expect(tonight().queryByText("Far one")).not.toBeOnTheScreen();
	});

	it("doesn't call a response kept from an earlier day today's", async () => {
		await open();
		await shows("Near one");
		responses["/neo"] = new Error("offline");
		clock += 2 * day;

		await act(() => neoFeed.refresh());
		await act(() => jest.advanceTimersByTimeAsync(1_000));

		await shows("Couldn’t refresh the asteroid feed. Showing the last update.");
		expect(
			tonight().getByText("From the near-Earth object feed loaded Fri, Dec 18, 8:00 PM CST."),
		).toBeOnTheScreen();
		expect(tonight().queryByText(/today/i)).not.toBeOnTheScreen();
	});
});

describe("a screen left open", () => {
	it("moves on to the next night at 06:00", async () => {
		clock = Date.parse("2026-12-19T11:59:59Z");
		await open();
		await shows(/^Tonight is Fri, Dec 18/);
		await shows(/^No launch has a confirmed time/);

		responses["/upcoming-launches"] = schedule([
			makeLaunch({ id: uuid(2), name: "Transporter-20", ...confirmed("2026-12-19T15:00:00Z") }),
		]);
		clock += 2_000;
		await act(() => jest.advanceTimersByTimeAsync(1_000));

		await shows(/^Tonight is Sat, Dec 19, 6:00 PM CST/);
	});
});

describe("a part that can't load", () => {
	const failed = { isLoading: false, failed: true };
	const parts: [string, Feed<unknown>][] = [
		["ISS trajectory", issFeed],
		["geomagnetic forecast", spaceWeatherFeed],
		["launch schedule", launchesFeed],
		["asteroid feed", neoFeed],
	];
	const content = {
		"ISS trajectory": /^Look /,
		"geomagnetic forecast": "Kp 2",
		"launch schedule": "Crew-12",
		"asteroid feed": "Near one",
	};

	it.each(parts)("leaves the others showing when it is the %s", async (subject, broken) => {
		jest.spyOn(broken, "getState").mockReturnValue(failed);
		await save();

		await open();

		await shows(`The ${subject} is unavailable right now.`);
		expect(tonight().getAllByRole("button", { name: "Try again" })).toHaveLength(1);
		for (const [other, text] of Object.entries(content)) {
			if (other !== subject) await shows(text);
		}
	});

	it("can be tried again", async () => {
		await open();
		responses["/neo"] = new Error("offline");
		await act(() => neoFeed.refresh());
		await shows("Couldn’t refresh the asteroid feed. Showing the last update.");
		expect(tonight().getByText("Near one")).toBeOnTheScreen();

		responses["/neo"] = { data: { near_earth_objects: [asteroid("Another", "100000", true)] } };
		await fireEvent.press(tonight().getByRole("button", { name: "Try again" }));

		await shows("Another");
		expect(tonight().getByText("Potentially hazardous")).toBeOnTheScreen();
		expect(tonight().queryByText(/^Couldn’t refresh/)).not.toBeOnTheScreen();
	});
});
