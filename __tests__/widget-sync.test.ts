import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import { Platform } from "react-native";

import { launchesFeed } from "@/api/feeds";
import { refreshInBackground } from "@/reminders/background";
import { followLaunch, restartReminders, syncReminders } from "@/reminders/store";
import { watchWidgetFeed, widgetSupported } from "@/widget/update";

import { confirmed, jsonResponse, makeLaunch, schedule } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

// As in a build that has the native module. Jest passes for Expo Go unless it says otherwise.
let mockInstalled = true;
let mockExpoGo = false;
jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	isRunningInExpoGo: () => mockExpoGo,
	requireOptionalNativeModule: (name: string) => (name === "ExpoWidgets" && mockInstalled ? {} : null),
}));
const mockWidget = { updateTimeline: jest.fn(), updateSnapshot: jest.fn(), reload: jest.fn() };
jest.mock("@/widget/next-launch", () => ({ __esModule: true, default: mockWidget }));

const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
const hour = 60 * 60_000;
const crew = makeLaunch({ name: "Crew-12", ...confirmed("2099-01-10T12:00:00Z") });

let clock = Date.parse("2098-06-01T00:00Z");

function serve(status = 200) {
	globalThis.fetch = jest.fn(async () => jsonResponse(schedule([crew]), status));
}

/** As the backend answers when it last collected the schedule `age` ago. */
function serveCollected(age: number) {
	const updatedAt = new Date(clock - age).toISOString();
	globalThis.fetch = jest.fn(async () => jsonResponse(schedule([crew], updatedAt)));
}

beforeEach(async () => {
	clock += 24 * hour;
	mockInstalled = true;
	mockExpoGo = false;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	restartReminders();
	await AsyncStorage.clear();
	notifications.system.reset();
	serve();
});

afterEach(async () => {
	await syncReminders();
	jest.restoreAllMocks();
});

const settle = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

describe("in the app", () => {
	it("writes a timeline after each successful load on iOS", async () => {
		await launchesFeed.refresh();
		mockWidget.updateTimeline.mockClear();
		const unwatch = watchWidgetFeed();
		await settle();
		clock += 1000;
		await launchesFeed.refresh();
		await settle();

		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(2);
		expect(mockWidget.updateTimeline.mock.calls[0][0][0].props.title).toBe("Crew-12");

		clock += 1000;
		serve(500);
		await launchesFeed.refresh();
		await settle();
		unwatch();

		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(2);
		expect(mockWidget.updateSnapshot).not.toHaveBeenCalled();
	});

	it("leaves the widget as it is while the schedule is out of date", async () => {
		const unwatch = watchWidgetFeed();
		await settle();
		mockWidget.updateTimeline.mockClear();

		serveCollected(3 * hour);
		await launchesFeed.refresh();
		await settle();
		expect(mockWidget.updateTimeline).not.toHaveBeenCalled();

		clock += 1000;
		serveCollected(0);
		await launchesFeed.refresh();
		await settle();
		unwatch();

		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(1);
	});

	it("redraws the widget on start, before there's any data", () => {
		mockWidget.reload.mockClear();
		const unwatch = watchWidgetFeed();
		unwatch();

		expect(mockWidget.reload).toHaveBeenCalledTimes(1);
	});

	it("writes a snapshot on Android", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		const unwatch = watchWidgetFeed();
		await launchesFeed.refresh();
		await settle();
		unwatch();

		expect(mockWidget.updateSnapshot).toHaveBeenLastCalledWith(
			expect.objectContaining({ title: "Crew-12", footer: expect.stringContaining("as of") }),
		);
		expect(mockWidget.updateTimeline).not.toHaveBeenCalled();
	});

	it("has no widget in Expo Go, or without the native module", () => {
		expect(widgetSupported()).toBe(true);

		mockExpoGo = true;
		expect(widgetSupported()).toBe(false);

		mockExpoGo = false;
		mockInstalled = false;
		expect(widgetSupported()).toBe(false);
	});
});

describe("in the background", () => {
	beforeEach(() => mockWidget.updateTimeline.mockReset());

	it("fetches for a widget with nothing followed, at most hourly", async () => {
		expect(await refreshInBackground()).toBe(Success);
		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(1);

		clock += hour - 1000;
		serve();
		expect(await refreshInBackground()).toBe(Success);
		expect(globalThis.fetch).not.toHaveBeenCalled();

		clock += 1000;
		expect(await refreshInBackground()).toBe(Success);
		expect(globalThis.fetch).toHaveBeenCalledTimes(1);
		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(2);
	});

	it("is due at once after an upgrade, whenever the old version last wrote", async () => {
		await AsyncStorage.setItem("spacebits.next-launch-widget", String(clock));

		expect(await refreshInBackground()).toBe(Success);
		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(1);
	});

	it("writes the widget on every fetch made for reminders", async () => {
		notifications.system.grant();
		await followLaunch(crew, clock);
		await syncReminders();

		await refreshInBackground();
		clock += 1000;
		await refreshInBackground();

		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(2);
	});

	it("sets the alerts before it writes the widget", async () => {
		notifications.system.grant();
		await followLaunch(crew, clock);
		await syncReminders();
		notifications.scheduleNotificationAsync.mockClear();
		globalThis.fetch = jest.fn(async () =>
			jsonResponse(schedule([{ ...crew, ...confirmed("2099-02-01T12:00:00Z") }])),
		);

		await refreshInBackground();

		const scheduled = notifications.scheduleNotificationAsync.mock.invocationCallOrder;
		expect(scheduled).toHaveLength(3);
		expect(mockWidget.updateTimeline.mock.invocationCallOrder[0]).toBeGreaterThan(Math.max(...scheduled));
	});

	it("leaves the widget alone, and tries again, when the fetch fails", async () => {
		serve(500);

		expect(await refreshInBackground()).toBe(Failed);
		expect(await refreshInBackground()).toBe(Failed);

		expect(globalThis.fetch).toHaveBeenCalledTimes(2);
		expect(mockWidget.updateTimeline).not.toHaveBeenCalled();
	});

	it("keeps fetching, without failing, until the schedule is fresh enough to write", async () => {
		serveCollected(3 * hour);

		expect(await refreshInBackground()).toBe(Success);
		expect(await refreshInBackground()).toBe(Success);
		expect(globalThis.fetch).toHaveBeenCalledTimes(2);
		expect(mockWidget.updateTimeline).not.toHaveBeenCalled();

		serveCollected(0);
		expect(await refreshInBackground()).toBe(Success);
		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(1);
	});

	it("reports a write that fails", async () => {
		mockWidget.updateTimeline.mockImplementation(() => {
			throw new Error("no layout");
		});

		expect(await refreshInBackground()).toBe(Failed);
	});

	it("still writes the widget when the saved bells can't be read", async () => {
		await AsyncStorage.setItem("spacebits.launch-reminders.v2", "not json");

		expect(await refreshInBackground()).toBe(Failed);
		expect(mockWidget.updateTimeline).toHaveBeenCalledTimes(1);
	});

	it("doesn't fetch without a widget or anything followed", async () => {
		mockInstalled = false;

		expect(await refreshInBackground()).toBe(Success);
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});
});
