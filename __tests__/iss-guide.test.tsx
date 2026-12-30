import AsyncStorage from "@react-native-async-storage/async-storage";
import { router as appRouter } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { AccessibilityInfo, AppState, Dimensions, Platform, type AppStateStatus } from "react-native";

import { issFeed } from "@/api/feeds";
import { restartIss } from "@/iss/store";
import { minute, timeSegments, utcMillis } from "@/lib/iss/feed";
import { searchPasses, type VisiblePass } from "@/lib/iss/passes";
import { declinationAt, lookAt } from "@/lib/iss/pointing";
import { restartReminders } from "@/reminders/store";

import { jsonResponse, schedule } from "./helpers/fixtures";
import { chicago, end, feed, start } from "./helpers/iss";
import * as notifications from "./helpers/notifications-mock";
import * as sensors from "./helpers/sensors-mock";

const { system } = notifications;
const key = "spacebits.iss-passes";
const trajectory = { generatedAt: utcMillis(feed.sourceGeneratedAtUtc), validFrom: start, validUntil: end };

/** Both of the fixture's passes over Chicago. The second climbs to its peak and then leaves. */
let passes: VisiblePass[];
let pass: VisiblePass;
let clock: number;
const appState = new Set<(status: AppStateStatus) => void>();
/** Already a mock, so restoring the spies doesn't undo what a test does to it. */
const read = jest.mocked(AsyncStorage.getItem);
const readStorage = read.getMockImplementation()!;

beforeAll(async () => {
	passes = await searchPasses(timeSegments(feed), chicago, start);
	pass = passes[1];
});

const save = (saved: VisiblePass[] = passes) =>
	AsyncStorage.setItem(
		key,
		JSON.stringify({
			place: chicago,
			alertsOn: false,
			forecast: { place: chicago, passes: saved, trajectory, loadedAt: start },
		}),
	);

const open = (time = Math.round(pass.start.time)) =>
	renderRouter("./src/app", { initialUrl: `/iss/guide?start=${time}` });

const listening = () => waitFor(() => expect(sensors.isListening()).toBe(true));
const stopped = () => {
	expect(sensors.isListening()).toBe(false);
	expect(sensors.awake.size).toBe(0);
};

/** Holds the phone pointing at an azimuth from true north, long enough for the smoothing to settle. */
async function point(azimuth: number, elevation: number, platform = "ios", strength = 50) {
	const readings = sensors.readingsFor(azimuth - declinationAt(chicago, start), elevation, platform, strength);
	await act(() => {
		for (let sample = 0; sample < 40; sample++) sensors.emit(readings);
	});
}

/** Once a screen is up, the fake timers have taken over the clock. */
async function passTime(time: number) {
	await act(() => {
		jest.setSystemTime(time - 1000);
		jest.advanceTimersByTime(1000);
	});
}

const resize = (width: number, height: number, screenWidth = width, screenHeight = height) =>
	act(() =>
		Dimensions.set({
			window: { width, height, scale: 3, fontScale: 1 },
			screen: { width: screenWidth, height: screenHeight, scale: 3, fontScale: 1 },
		}),
	);

beforeEach(async () => {
	// The size Jest reports by itself would count as a tablet on Android.
	await resize(390, 844);
	jest.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
	clock = pass.start.time - 5 * minute;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "log").mockImplementation(() => {});
	appState.clear();
	jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
		appState.add(listener);
		return { remove: () => appState.delete(listener) } as never;
	});
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		jsonResponse(String(url).endsWith("/iss") ? feed : { ...schedule([]), people: [] }),
	);
	await issFeed.refresh();
	restartIss();
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	sensors.resetSensors();
	await save();
});

afterEach(() => {
	read.mockImplementation(readStorage);
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("before the pass", () => {
	it("counts down, and says where the station will appear", async () => {
		await open();

		expect(await screen.findByText("Appears in 5 min")).toBeOnTheScreen();
		expect(screen.getByText("Where it appears")).toBeOnTheScreen();
		expect(screen.getByText("Face NW, 320°")).toBeOnTheScreen();
		expect(screen.getByText("Look 10° above the horizon")).toBeOnTheScreen();
		expect(screen.getByText("A fist at arm’s length is about 10°.")).toBeOnTheScreen();
		expect(screen.getByText(/^It climbs to 15° in the N/)).toBeOnTheScreen();
		expect(screen.getByText(/^Waiting for the compass/)).toBeOnTheScreen();

		await passTime(pass.start.time - 4 * minute - 30_000);

		expect(screen.getByText("Appears in 4 min 30 sec")).toBeOnTheScreen();
	});

	it("leads the phone to that point", async () => {
		await open();
		await listening();
		expect(sensors.awake.size).toBe(1);
		expect(sensors.Accelerometer.setUpdateInterval).toHaveBeenCalledWith(100);
		expect(sensors.Magnetometer.setUpdateInterval).toHaveBeenCalledWith(100);

		await point(280, 10);
		expect(screen.getByText("Turn right 40°")).toBeOnTheScreen();
		expect(screen.queryByText(/^Tilt/)).not.toBeOnTheScreen();
		expect(screen.getByTestId("arrow")).toHaveStyle({ transform: [{ rotate: "90deg" }] });
		expect(screen.getByLabelText("Target 10° up, phone pointing 10° up")).toBeOnTheScreen();

		await point(320, -5);
		expect(screen.getByText("Tilt up 15°")).toBeOnTheScreen();
		expect(screen.queryByText(/^Turn/)).not.toBeOnTheScreen();

		await point(0, 40);
		expect(screen.getByText("Turn left 40°")).toBeOnTheScreen();
		expect(screen.getByText("Tilt down 30°")).toBeOnTheScreen();

		await point(322, 12);
		expect(screen.getByText("On target")).toBeOnTheScreen();
		expect(screen.queryByTestId("arrow")).not.toBeOnTheScreen();
		expect(screen.getByText(/^Phone compasses can be off/)).toBeOnTheScreen();
		expect(screen.queryByText(/^Something is disturbing/)).not.toBeOnTheScreen();
	});

	it("reads Android’s accelerometer the other way round", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await open();
		await listening();

		await point(280, 25, "android");

		expect(screen.getByText("Turn right 40°")).toBeOnTheScreen();
		expect(screen.getByText("Tilt down 15°")).toBeOnTheScreen();
	});

	it.each([8, 120])("warns when the field is %d µT", async (strength) => {
		await open();
		await listening();

		await point(280, 10, "ios", strength);

		expect(screen.getByText(/^Something is disturbing the compass/)).toBeOnTheScreen();
	});
});

describe("during the pass", () => {
	it("follows the station as it moves", async () => {
		clock = pass.start.time + 30_000;
		await open();
		await listening();
		const segments = timeSegments(feed);
		const first = lookAt(segments, chicago, clock)!;

		await point(first.azimuth, first.elevation);
		expect(screen.getByText("On target")).toBeOnTheScreen();
		expect(screen.getByText(/^Visible now, for another 2 min/)).toBeOnTheScreen();
		expect(screen.getByText("Where to look")).toBeOnTheScreen();
		expect(screen.queryByText(/approximate/)).not.toBeOnTheScreen();

		await passTime(pass.start.time + 120_000);

		const later = lookAt(segments, chicago, pass.start.time + 120_000)!;
		expect(screen.getByText(`Look ${Math.round(later.elevation)}° above the horizon`)).toBeOnTheScreen();
		expect(screen.getByText(/^Turn right/)).toBeOnTheScreen();
	});

	it("points at the saved peak, then the saved end, without a trajectory for now", async () => {
		// The same pass a day on, past the end of the trajectory.
		const shift = 24 * 60 * minute;
		const later = JSON.parse(JSON.stringify(pass)) as VisiblePass;
		for (const moment of [later.start, later.peak, later.end]) moment.time += shift;
		await save([later]);
		clock = later.start.time + 30_000;

		await open(Math.round(later.start.time));

		expect(await screen.findByText(/approximate: it points at where the pass peaks/)).toBeOnTheScreen();
		expect(screen.getByText(`Look ${Math.round(later.peak.elevation)}° above the horizon`)).toBeOnTheScreen();
		await listening();
		await point(later.peak.azimuth, later.peak.elevation);
		expect(screen.getByText("On target")).toBeOnTheScreen();

		await passTime(later.peak.time + 5_000);

		expect(screen.getByText(/approximate: it points at where the pass ends/)).toBeOnTheScreen();
		expect(screen.getByText(/^It heads N and disappears/)).toBeOnTheScreen();
	});

	it("stops the sensors once the pass is over", async () => {
		clock = pass.end.time - 500;
		await open();
		await listening();

		await passTime(pass.end.time + 1000);

		expect(screen.getByText("This pass is over")).toBeOnTheScreen();
		expect(screen.queryByText(/^Point the top/)).not.toBeOnTheScreen();
		await waitFor(stopped);
	});
});

describe("when there’s nothing to guide to", () => {
	it("says a finished pass is over, and starts no sensors", async () => {
		clock = pass.end.time + minute;

		await open();

		expect(await screen.findByText("This pass is over")).toBeOnTheScreen();
		expect(sensors.Magnetometer.isAvailableAsync).not.toHaveBeenCalled();
		stopped();
	});

	it("says it is loading", async () => {
		read.mockImplementation(() => new Promise(() => {}));

		await open();

		expect(screen.getByLabelText("Loading the pass")).toBeOnTheScreen();
		stopped();
	});

	it("says when the saved place can’t be read", async () => {
		read.mockRejectedValue(new Error("no"));

		await open();

		expect(await screen.findByText(/^Couldn’t read your saved place/)).toBeOnTheScreen();
		stopped();
	});

	it("asks for a place when there is none", async () => {
		await AsyncStorage.clear();

		await open();

		expect(await screen.findByText(/^Set your viewing place/)).toBeOnTheScreen();
		stopped();
	});

	it("says when the pass is no longer listed", async () => {
		await open(Math.round(pass.start.time) + 30 * minute);

		expect(await screen.findByText(/^This pass is no longer listed/)).toBeOnTheScreen();
		stopped();
	});

	it("says an old pass that isn’t listed is over", async () => {
		await open(Math.round(clock) - 60 * minute);

		expect(await screen.findByText("That pass is over.")).toBeOnTheScreen();
		stopped();
	});
});

describe("without the sensors", () => {
	const words = () => {
		expect(screen.getByText("Face NW, 320°")).toBeOnTheScreen();
		expect(screen.queryByTestId("arrow")).not.toBeOnTheScreen();
		expect(screen.queryByText(/^Point the top/)).not.toBeOnTheScreen();
	};

	it("gives the directions in words, and says why", async () => {
		sensors.Magnetometer.isAvailableAsync.mockResolvedValue(false);

		await open();

		expect(await screen.findByText(/^This device doesn’t have the compass/)).toBeOnTheScreen();
		words();
		expect(sensors.isListening()).toBe(false);
	});

	it("says a browser has no compass", async () => {
		jest.replaceProperty(Platform, "OS", "web");
		sensors.Magnetometer.isAvailableAsync.mockResolvedValue(false);

		await open();

		expect(await screen.findByText(/^A browser can’t use your phone’s compass/)).toBeOnTheScreen();
		words();
	});

	it("carries on when a sensor fails", async () => {
		sensors.Accelerometer.addListener.mockImplementationOnce(() => {
			throw new Error("no");
		});

		await open();

		expect(await screen.findByText(/^Couldn’t read this device’s sensors/)).toBeOnTheScreen();
		words();
		// The one that did start is let go.
		expect(sensors.isListening()).toBe(false);
	});

	it("lets the screen sleep until the pass is near", async () => {
		clock = pass.start.time - 60 * minute;

		await open();
		await listening();
		expect(sensors.awake.size).toBe(0);

		await passTime(pass.start.time - 10 * minute);
		await waitFor(() => expect(sensors.awake.size).toBe(1));
	});

	it("carries on when the screen can’t be kept awake", async () => {
		sensors.activateKeepAwakeAsync.mockRejectedValueOnce(new Error("no"));

		await open();
		await listening();
		await point(280, 10);

		expect(screen.getByText("Turn right 40°")).toBeOnTheScreen();
	});
});

describe("on a screen the arrow can’t be trusted on", () => {
	const none = (reason: RegExp) => {
		expect(screen.getByText(reason)).toBeOnTheScreen();
		expect(screen.getByText("Face NW, 320°")).toBeOnTheScreen();
		expect(screen.queryByTestId("arrow")).not.toBeOnTheScreen();
		expect(sensors.isListening()).toBe(false);
	};

	it("has no arrow on an iPad", async () => {
		jest.spyOn(Platform as typeof Platform & { isPad: boolean }, "isPad", "get").mockReturnValue(true);

		await open();

		expect(await screen.findByText("Appears in 5 min")).toBeOnTheScreen();
		none(/^The arrow only works on a phone/);
		expect(sensors.Magnetometer.isAvailableAsync).not.toHaveBeenCalled();
	});

	it("has no arrow on an Android tablet in split screen", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await resize(420, 600, 800, 1280);

		await open();

		expect(await screen.findByText("Appears in 5 min")).toBeOnTheScreen();
		none(/^The arrow only works on a phone/);
		expect(sensors.Magnetometer.isAvailableAsync).not.toHaveBeenCalled();
	});

	it("has no arrow on an Android tablet", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await resize(800, 1280);

		await open();

		expect(await screen.findByText("Appears in 5 min")).toBeOnTheScreen();
		none(/^The arrow only works on a phone/);
	});

	it("drops the arrow while the window is wider than tall", async () => {
		await open();
		await listening();
		await point(280, 10);

		await resize(844, 390);

		none(/^The arrow needs an upright screen/);

		await resize(390, 844);
		await listening();
		await point(280, 10);
		expect(screen.getByTestId("arrow")).toBeOnTheScreen();
	});
});

describe("the readings", () => {
	it("doesn’t take a waved phone for a disturbed field", async () => {
		await open();
		await listening();

		// The field keeps its strength while its direction in the phone swings right round.
		await act(() => {
			for (let sample = 0; sample < 20; sample++) {
				sensors.emit(sensors.readingsFor(sample % 2 ? 0 : 180, sample % 2 ? 60 : -60));
			}
		});

		expect(screen.getByTestId("arrow")).toBeOnTheScreen();
		expect(screen.queryByText(/^Something is disturbing/)).not.toBeOnTheScreen();
	});

	it("waits while the compass reports nothing", async () => {
		await open();
		await listening();

		await point(280, 10, "ios", 0);

		expect(screen.getByText(/^Waiting for the compass/)).toBeOnTheScreen();
		expect(screen.queryByText(/^Something is disturbing/)).not.toBeOnTheScreen();
	});

	it("doesn’t swap sides for a target straight behind", async () => {
		await open();
		await listening();
		await point(145, 10);
		expect(screen.getByText("Turn right 175°")).toBeOnTheScreen();

		await point(135, 10);

		expect(screen.getByText("Turn right 185°")).toBeOnTheScreen();
	});
});

describe("VoiceOver", () => {
	const announce = () => jest.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.map(([said]) => said);
	const wait = (milliseconds: number) => act(() => jest.advanceTimersByTime(milliseconds));

	it("is told of changes, at most every 2 seconds, and always of the last", async () => {
		await open();
		await listening();

		await point(280, 10);
		await wait(0);
		expect(announce()).toEqual(["Turn right 40°"]);

		await point(300, 10);
		await wait(500);
		await point(322, 10);
		await wait(500);
		expect(announce()).toEqual(["Turn right 40°"]);

		await wait(1000);
		expect(announce()).toEqual(["Turn right 40°", "On target"]);

		await wait(5000);
		expect(announce()).toHaveLength(2);
	});

	it("is left to the live region on Android", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await open();
		await listening();

		await point(280, 10, "android");
		await wait(3000);

		expect(announce()).toEqual([]);
	});
});

describe("saving power", () => {
	const change = (status: AppStateStatus) => act(() => appState.forEach((listener) => listener(status)));

	it("lets go of the sensors and the screen while the app is away", async () => {
		await open();
		await listening();

		await change("background");
		await waitFor(stopped);

		await change("active");
		await listening();
		expect(sensors.Accelerometer.listeners.size).toBe(1);
		expect(sensors.awake.size).toBe(1);
	});

	it("lets go of them on leaving the screen", async () => {
		const router = await open();
		await listening();

		await act(() => appRouter.back());

		expect(router.getPathname()).toBe("/iss");
		await waitFor(stopped);
	});
});

it("opens from a pass in the list", async () => {
	clock = passes[0].start.time - 5 * minute;
	const router = await renderRouter("./src/app", { initialUrl: "/iss" });

	const buttons = await screen.findAllByRole("button", { name: "Point me there" });
	expect(buttons).toHaveLength(2);
	await fireEvent.press(buttons[1]);

	expect(router.getPathname()).toBe("/iss/guide");
	expect(router.getSearchParams()).toMatchObject({ start: String(Math.round(pass.start.time)) });
	expect(await screen.findByText(/^Appears in 1 hr/)).toBeOnTheScreen();
});

describe("a tapped pass alert", () => {
	// The app ignores a tap it has already seen, so each one here has a date of its own.
	let taps = 0;
	const response = (time: number) =>
		({
			actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
			notification: {
				date: ++taps,
				request: { identifier: `iss-pass:${Math.round(time)}`, content: { data: {} } },
			},
		}) as never;
	const tap = (time: number) => act(() => system.listeners.forEach((listener) => listener(response(time))));

	it.each(["/people", "/iss"])("opens the guide for that pass from %s, over the list", async (initialUrl) => {
		const router = await renderRouter("./src/app", { initialUrl });
		await waitFor(() => expect(system.listeners.size).toBe(1));

		await tap(pass.start.time);

		expect(router.getPathname()).toBe("/iss/guide");
		expect(await screen.findByText("Appears in 5 min")).toBeOnTheScreen();
		expect(notifications.clearLastNotificationResponse).toHaveBeenCalled();
		await act(() => appRouter.back());
		expect(router.getPathname()).toBe("/iss");
	});

	it("opens the guide when it started the app", async () => {
		system.lastResponse = response(passes[0].start.time);

		const router = await renderRouter("./src/app", { initialUrl: "/" });

		await waitFor(() => expect(router.getPathname()).toBe("/iss/guide"));
		expect(router.getSearchParams()).toMatchObject({ start: String(Math.round(passes[0].start.time)) });
	});

	it("turns an open guide to the other pass", async () => {
		const router = await open(Math.round(passes[0].start.time));
		await waitFor(() => expect(system.listeners.size).toBe(1));

		await tap(pass.start.time);

		expect(router.getSearchParams()).toMatchObject({ start: String(Math.round(pass.start.time)) });
		expect(await screen.findByText("Appears in 5 min")).toBeOnTheScreen();
		await listening();
		expect(sensors.Accelerometer.listeners.size).toBe(1);
		expect(sensors.Magnetometer.listeners.size).toBe(1);
	});
});
