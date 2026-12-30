import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import * as Location from "expo-location";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Alert, AppState, Platform, type AppStateStatus } from "react-native";

import { issFeed } from "@/api/feeds";
import { getIssState, restartIss } from "@/iss/store";
import { restartReminders } from "@/reminders/store";

import { jsonResponse, schedule } from "./helpers/fixtures";
import { chicago, end, feed, reference, start } from "./helpers/iss";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const key = "spacebits.iss-passes";
const hour = 60 * 60_000;
/** The calculation takes a turn of the clock for each batch. */
const patience = { timeout: 5_000 };

let clock = start;

const save = (value: object) => AsyncStorage.setItem(key, JSON.stringify(value));
const open = () => renderRouter("./src/app", { initialUrl: "/iss" });
const enter = async (latitude: string, longitude: string) => {
	await fireEvent.changeText(await screen.findByLabelText("Latitude"), latitude);
	await fireEvent.changeText(screen.getByLabelText("Longitude"), longitude);
	await fireEvent.press(screen.getByRole("button", { name: "Save place" }));
};
const passes = () => screen.findAllByText("Disappears", {}, patience);
const alerts = () => screen.getByRole("switch", { name: "ISS pass alerts" });

beforeEach(async () => {
	// The feed is shared between tests, so each one starts later than the last to make it load afresh.
	clock += 2 * hour;
	if (clock > start + 10 * hour) clock = start;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "log").mockImplementation(() => {});
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		jsonResponse(String(url).endsWith("/iss") ? feed : { ...schedule([]), people: [] }),
	);
	await issFeed.refresh();
	restartIss();
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	jest.mocked(BackgroundTask.registerTaskAsync).mockClear();
	jest.mocked(BackgroundTask.unregisterTaskAsync).mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe("choosing a place", () => {
	it("takes coordinates typed in, and lists the passes", async () => {
		await open();

		await enter("41.8781", "-87,6298");

		expect(await passes()).toHaveLength(2);
		expect(screen.getByText("41.878°, -87.630°")).toBeOnTheScreen();
		expect(screen.getAllByText(/Dec 19, .*\d:\d\d:\d\d/)).toHaveLength(2);
		expect(screen.getAllByText("NE at 17°").length).toBeGreaterThan(0);
		expect(screen.getByText(/^The trajectory reaches/)).toBeOnTheScreen();
		expect(screen.getByText(/at least 10° above the horizon/)).toBeOnTheScreen();
		expect(getIssState().place).toEqual(chicago);
	});

	it("explains coordinates it can't use", async () => {
		await open();

		await enter("91", "0");

		expect(screen.getByText(/^Enter a latitude from/)).toBeOnTheScreen();
		expect(getIssState().place).toBeUndefined();
	});

	it("can use the device's location", async () => {
		await open();

		await fireEvent.press(await screen.findByRole("button", { name: "Use my location" }));

		expect(await screen.findByText("41.878°, -87.630°")).toBeOnTheScreen();
		expect(await passes()).toHaveLength(2);
	});

	it("says when location is declined", async () => {
		jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({
			status: "denied",
			canAskAgain: false,
		} as never);
		await open();

		await fireEvent.press(await screen.findByRole("button", { name: "Use my location" }));

		expect(await screen.findByText(/^Location permission was declined/)).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Open Settings" })).toBeOnTheScreen();
	});

	it("lets the place be changed or cleared", async () => {
		await save({ place: chicago, alertsOn: false });
		await open();

		await fireEvent.press(await screen.findByRole("button", { name: "Change place" }));
		expect(screen.getByLabelText("Latitude").props.value).toBe("41.8781");
		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		await fireEvent.press(screen.getByRole("button", { name: "Clear place" }));

		expect(await screen.findByRole("button", { name: "Use my location" })).toBeOnTheScreen();
		expect(screen.queryByRole("switch", { name: "ISS pass alerts" })).not.toBeOnTheScreen();
		expect(screen.queryByText("Disappears")).not.toBeOnTheScreen();
	});
});

describe("what the screen says", () => {
	it("says when there are no passes", async () => {
		await save({ place: { latitude: 89, longitude: 0 }, alertsOn: false });

		await open();

		expect(await screen.findByText(/^No visible passes through/, {}, patience)).toBeOnTheScreen();
	});

	it("says when the trajectory has run out", async () => {
		await save({ place: chicago, alertsOn: false });
		clock = end + hour;

		await open();

		expect(await screen.findByText(/doesn’t reach the current time/, {}, patience)).toBeOnTheScreen();
		expect(screen.queryByText("Disappears")).not.toBeOnTheScreen();
	});

	it("marks a pass in progress", async () => {
		await save({ place: chicago, alertsOn: false });
		clock = Date.parse(reference.chicago.passes[0].start.time) + 20_000;

		await open();

		expect(await screen.findByText("In progress", {}, patience)).toBeOnTheScreen();
	});
});

describe("alerts on the screen", () => {
	it("says what has been set, and keeps the background task while they're on", async () => {
		await save({ place: chicago, alertsOn: false });
		await open();
		await passes();
		expect(screen.getByText(/^Get an alert 10 minutes before/)).toBeOnTheScreen();
		await waitFor(() => expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalled());

		await fireEvent(alerts(), "valueChange", true);

		expect(await screen.findByText("Alerts are set for the next 2 passes, 10 minutes before.")).toBeOnTheScreen();
		expect(screen.getByText(/^Predictions only change when the app refreshes/)).toBeOnTheScreen();
		expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledWith("spacebits.launch-reminders", expect.anything());

		await fireEvent(alerts(), "valueChange", false);
		await waitFor(() => expect(system.held.size).toBe(0));
	});

	it("says when notifications have since been turned off", async () => {
		await save({ place: chicago, alertsOn: true });
		system.refuse();
		system.permission = system.answer;

		await open();

		expect(await screen.findByText(/^Notifications are turned off/, {}, patience)).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Open Settings" })).toBeOnTheScreen();
	});

	it("says when the Android channel is off", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await save({ place: chicago, alertsOn: true });
		system.grant();
		system.channelOff = true;

		await open();

		expect(await screen.findByText(/^“ISS passes” notifications are turned off/, {}, patience)).toBeOnTheScreen();
	});

	it("warns that alerts may be late without exact alarms", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await save({ place: chicago, alertsOn: true });
		system.grant();
		system.exact = false;

		await open();
		await fireEvent.press(await screen.findByRole("button", { name: "Allow exact timing" }, patience));

		await waitFor(() => expect(screen.queryByText(/^Alerts may arrive late/)).not.toBeOnTheScreen());
	});

	it("says when alerts couldn't be set", async () => {
		await save({ place: chicago, alertsOn: true });
		system.grant();
		notifications.scheduleNotificationAsync.mockImplementation(async () => {
			throw new Error("no");
		});

		await open();

		expect(await screen.findByText(/^Couldn’t set 2 alerts/, {}, patience)).toBeOnTheScreen();
		notifications.scheduleNotificationAsync.mockImplementation(async (request) => {
			system.held.set(request.identifier!, request);
			return request.identifier!;
		});
	});

	it("has no switch on the web, where the passes still show", async () => {
		jest.replaceProperty(Platform, "OS", "web");
		await save({ place: chicago, alertsOn: false });

		await open();

		expect(await passes()).toHaveLength(2);
		expect(screen.queryByRole("switch")).not.toBeOnTheScreen();
		expect(notifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
	});
});

describe("coming back to the app", () => {
	const listeners = new Set<(status: AppStateStatus) => void>();
	const comeBack = () => act(() => listeners.forEach((listener) => listener("active")));
	const downloads = () => jest.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/iss")).length;

	beforeEach(() => {
		listeners.clear();
		jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
			listeners.add(listener);
			return { remove: () => listeners.delete(listener) } as never;
		});
	});

	it.each([
		["/people", "0 people are in space right now.", 0],
		["/iss", "41.878°, -87.630°", 1],
	])("from %s downloads the trajectory only if that is the ISS tab", async (initialUrl, shown, expected) => {
		await save({ place: chicago, alertsOn: false });
		await renderRouter("./src/app", { initialUrl });
		await screen.findByText(shown);
		await act(async () => {});
		jest.mocked(fetch).mockClear();
		// By now the fake timers have taken over the clock.
		jest.setSystemTime(Date.now() + 2 * hour);

		await comeBack();

		expect(downloads()).toBe(expected);
	});
});

it("opens the guide from a tapped pass alert", async () => {
	const router = await renderRouter("./src/app", { initialUrl: "/people" });
	await waitFor(() => expect(system.listeners.size).toBe(1));
	const response = {
		actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
		notification: { date: 1, request: { identifier: "iss-pass:1", content: { data: {} } } },
	} as never;

	await act(() => system.listeners.forEach((listener) => listener(response)));

	expect(router.getPathname()).toBe("/iss/guide");
	expect(router.getSearchParams()).toMatchObject({ start: "1" });
	expect(notifications.clearLastNotificationResponse).toHaveBeenCalled();
});
