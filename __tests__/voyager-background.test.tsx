// How a ping is looked after without its screen: the background task, and coming back to the app.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as BackgroundTask from "expo-background-task";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform, type AppStateStatus } from "react-native";

import { deepSpaceFeed } from "@/api/feeds";
import { restartIss } from "@/iss/store";
import { backgroundTaskName } from "@/reminders/background";
import { followLaunch, restartReminders } from "@/reminders/store";
import { usePingInFlight, usePingSync } from "@/voyager/runtime";
import { restartPing, startPing } from "@/voyager/store";

import { jsonResponse, makeDeepSpace, makeLaunch } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const hour = 60 * 60_000;
const day = 24 * hour;
const morning = Date.parse("2026-12-25T12:00:00Z");
let clock = morning;

/** What the app handed the system when it loaded, taken before anything clears the mock. */
const [[definedName, task]] = jest.mocked(TaskManager.defineTask).mock.calls;
let isRegistered = false;
/** As the system would: only a task that is registered gets run, in an app with nothing loaded. */
async function systemRunsTasks() {
	if (!isRegistered) return false;
	system.held.clear();
	restartPing();
	restartReminders();
	restartIss();
	await act(async () => void (await task({} as never)));
	return true;
}

/** Call before rendering. Returns what brings the app back to the front. */
function watchAppState() {
	const listeners = new Set<(status: AppStateStatus) => void>();
	jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
		listeners.add(listener);
		return { remove: () => listeners.delete(listener) } as never;
	});
	return () => act(async () => listeners.forEach((listener) => listener("active")));
}
const save = (sentAt: number) =>
	AsyncStorage.setItem("spacebits.voyager-ping", JSON.stringify({ sentAt, arrivesAt: sentAt + day }));
const open = () => renderRouter("./src/app", { initialUrl: "/tonight/voyager" });
/** Moves the clock and the timers on together. */
const pass = (time: number) =>
	act(async () => {
		clock += time;
		await jest.advanceTimersByTimeAsync(time);
	});

beforeEach(async () => {
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		jsonResponse(
			String(url).endsWith("/deep-space")
				? makeDeepSpace()
				: { launches: { result: [] }, people: [], data: { near_earth_objects: [] } },
		),
	);
	clock = morning - 30 * day;
	await deepSpaceFeed.refresh();
	clock = morning;
	restartPing();
	restartIss();
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
	isRegistered = false;
	jest.mocked(BackgroundTask.registerTaskAsync).mockImplementation(async (name) => {
		if (name === definedName) isRegistered = true;
	});
	jest.mocked(BackgroundTask.unregisterTaskAsync).mockImplementation(async () => {
		isRegistered = false;
	});
});

afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("the background task", () => {
	it("is registered by sending a ping, and puts back its alert and Android channel", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await open();
		const send = await screen.findByRole("button", { name: "Send ping" });
		expect(isRegistered).toBe(false);

		await fireEvent.press(send);
		await waitFor(() => expect(isRegistered).toBe(true));
		expect(definedName).toBe(backgroundTaskName);
		notifications.setNotificationChannelAsync.mockClear();

		expect(await systemRunsTasks()).toBe(true);

		expect([...system.held.keys()]).toEqual([`voyager-ping:${morning}`]);
		expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith("voyager-ping", expect.anything());
	});

	it("is unregistered when the ping arrives with the app open", async () => {
		await save(morning - hour);
		await open();
		await waitFor(() => expect(isRegistered).toBe(true));

		await pass(day - hour - 1000);
		expect(isRegistered).toBe(true);
		await pass(1000);

		await waitFor(() => expect(isRegistered).toBe(false));
	});

	it("is registered again for a launch after unregistering itself while the app slept", async () => {
		const comeBack = watchAppState();
		await save(morning - hour);
		await open();
		await waitFor(() => expect(isRegistered).toBe(true));

		// Time goes by without the app's timers, as in Android's deep sleep, and then the task runs. Rendering has
		// put in Jest's clock, which this moves without firing anything.
		jest.setSystemTime(morning + day);
		await act(async () => void (await task({} as never)));
		expect(isRegistered).toBe(false);
		await comeBack();
		await act(async () => void (await followLaunch(makeLaunch({ t0: "2099-01-10T12:00Z" }), Date.now())));

		await waitFor(() => expect(isRegistered).toBe(true));
	});

	it("is unregistered by opening the app after the ping has arrived", async () => {
		isRegistered = true;
		await save(morning - 2 * day);

		await open();

		await waitFor(() => expect(isRegistered).toBe(false));
	});

	it("unregisters itself if the ping arrives while the app is closed", async () => {
		await save(morning - hour);
		isRegistered = true;

		await systemRunsTasks();
		expect(isRegistered).toBe(true);

		clock += day;
		await systemRunsTasks();
		expect(isRegistered).toBe(false);
	});

	it("stays registered for a followed launch after the ping arrives", async () => {
		await save(morning - 2 * day);
		await AsyncStorage.setItem(
			"spacebits.launch-reminders",
			JSON.stringify([{ id: 1, title: "Crew-12", seenAt: morning }]),
		);
		isRegistered = true;

		await systemRunsTasks();

		expect(isRegistered).toBe(true);
	});
});

it("checks the alert again on coming back to the app", async () => {
	const comeBack = watchAppState();
	await save(morning - hour);
	await renderHook(() => usePingSync());
	await waitFor(() => expect(system.held.size).toBe(1));

	system.held.clear();
	await comeBack();

	await waitFor(() => expect(system.held.size).toBe(1));
});

it("counts a ping sent after the clock was put back as in flight", async () => {
	// First read while the clock was days ahead.
	clock = morning + 3 * day;
	const { result } = await renderHook(() => usePingInFlight());

	clock = morning;
	await act(async () => void (await startPing(day / 1000)));

	await waitFor(() => expect(result.current.isInFlight).toBe(true));
});
