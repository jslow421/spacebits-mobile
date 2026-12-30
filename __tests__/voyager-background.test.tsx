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

import { registered } from "./helpers/background-mock";
import { confirmed, jsonResponse, makeDeepSpace, makeLaunch, schedule } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

// As on a phone with a development build, where there can be a widget, unless a test says otherwise.
let mockHasWidget = true;
jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	isRunningInExpoGo: () => false,
	requireOptionalNativeModule: (name: string) => {
		if (name !== "ExpoWidgets") return jest.requireActual("expo").requireOptionalNativeModule(name);
		return mockHasWidget ? {} : null;
	},
}));
const mockWidget = { updateTimeline: jest.fn(), updateSnapshot: jest.fn(), reload: jest.fn() };
jest.mock("@/widget/next-launch", () => ({ __esModule: true, default: mockWidget }));

const { system } = notifications;
const hour = 60 * 60_000;
const day = 24 * hour;
const morning = Date.parse("2026-12-25T12:00:00Z");
let clock = morning;

/** What the app handed the system when it loaded, taken before anything clears the mock. */
const [[definedName, task]] = jest.mocked(TaskManager.defineTask).mock.calls;
/** The fewest minutes between runs that the task is registered with, if it is. */
const interval = () =>
	(registered.get(backgroundTaskName) as BackgroundTask.BackgroundTaskOptions | undefined)?.minimumInterval;
const register = (minimumInterval: number) => registered.set(backgroundTaskName, { minimumInterval });
/** As the system would: only a task that is registered gets run, in an app with nothing loaded. */
async function systemRunsTasks() {
	if (!registered.has(definedName)) return false;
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
	const others = { people: [], data: { near_earth_objects: [] } };
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
		if (String(url).endsWith("/deep-space")) return jsonResponse(makeDeepSpace());
		if (String(url).endsWith("/upcomingLaunches")) return jsonResponse({ launches: { result: [] } });
		return jsonResponse({ ...schedule([]), ...others });
	});
	clock = morning - 30 * day;
	await deepSpaceFeed.refresh();
	clock = morning;
	restartPing();
	restartIss();
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
	mockHasWidget = true;
	registered.clear();
	jest.mocked(BackgroundTask.registerTaskAsync).mockClear();
	jest.mocked(BackgroundTask.unregisterTaskAsync).mockClear();
});

afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("the background task", () => {
	const expectUntouched = () => {
		expect(BackgroundTask.registerTaskAsync).not.toHaveBeenCalled();
		expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
	};

	it("is sped up by sending a ping, and puts back its alert and Android channel", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await open();
		const send = await screen.findByRole("button", { name: "Send ping" });
		// With only the widget to run it for.
		await waitFor(() => expect(interval()).toBe(60));

		await fireEvent.press(send);
		await waitFor(() => expect(interval()).toBe(15));
		expect(definedName).toBe(backgroundTaskName);
		notifications.setNotificationChannelAsync.mockClear();

		expect(await systemRunsTasks()).toBe(true);

		expect([...system.held.keys()]).toEqual([`voyager-ping:${morning}`]);
		expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith("voyager-ping", expect.anything());
	});

	it("isn’t slowed down while the saved ping is still being read", async () => {
		register(15);
		await save(morning - hour);
		const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		jest.spyOn(AsyncStorage, "getItem").mockImplementation((key) =>
			key === "spacebits.voyager-ping" ? held.then(() => read(key)) : read(key),
		);

		await open();
		await act(async () => {});
		await act(async () => release());
		await waitFor(() => expect(system.held.size).toBe(1));

		expectUntouched();
	});

	it("is slowed down when the ping arrives with the app open", async () => {
		await save(morning - hour);
		await open();
		await waitFor(() => expect(interval()).toBe(15));

		await pass(day - hour - 1000);
		expect(interval()).toBe(15);
		await pass(1000);

		await waitFor(() => expect(interval()).toBe(60));
	});

	it("is left alone by its own run, then slowed down on coming back, and sped up for a launch", async () => {
		const comeBack = watchAppState();
		await save(morning - hour);
		await open();
		await waitFor(() => expect(interval()).toBe(15));
		jest.mocked(BackgroundTask.registerTaskAsync).mockClear();
		jest.mocked(BackgroundTask.unregisterTaskAsync).mockClear();

		// Time goes by without the app's timers, as in Android's deep sleep, and then the task runs. Rendering has
		// put in Jest's clock, which this moves without firing anything.
		jest.setSystemTime(morning + day);
		await act(async () => void (await task({} as never)));
		expectUntouched();
		await comeBack();
		await waitFor(() => expect(interval()).toBe(60));
		await act(async () => void (await followLaunch(makeLaunch(confirmed("2099-01-10T12:00:00Z")), Date.now())));

		await waitFor(() => expect(interval()).toBe(15));
	});

	it("is slowed down by opening the app after the ping has arrived", async () => {
		register(15);
		await save(morning - 2 * day);

		await open();

		await waitFor(() => expect(interval()).toBe(60));
	});

	it("is unregistered after the ping arrives where there’s no widget", async () => {
		mockHasWidget = false;
		await save(morning - hour);
		await open();
		await waitFor(() => expect(interval()).toBe(15));

		await pass(day - hour);

		await waitFor(() => expect(registered.has(backgroundTaskName)).toBe(false));
	});

	it("keeps its registration through runs in which the ping arrives, with the app closed", async () => {
		await save(morning - hour);
		register(15);

		expect(await systemRunsTasks()).toBe(true);
		clock += day;
		expect(await systemRunsTasks()).toBe(true);

		expect(interval()).toBe(15);
		expectUntouched();
	});

	it("stays as it is for a followed launch after the ping arrives", async () => {
		await save(morning - 2 * day);
		await AsyncStorage.setItem(
			"spacebits.launch-reminders",
			JSON.stringify([{ id: 1, title: "Crew-12", seenAt: morning }]),
		);
		register(15);

		await systemRunsTasks();

		expect(interval()).toBe(15);
		expectUntouched();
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
