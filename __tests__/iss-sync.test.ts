import AsyncStorage from "@react-native-async-storage/async-storage";
import { waitFor } from "@testing-library/react-native";
import * as BackgroundTask from "expo-background-task";
import { Alert, Linking, Platform } from "react-native";

import { issFeed, launchesFeed } from "@/api/feeds";
import {
	getIssState,
	loadIss,
	restartIss,
	setAlertsOn,
	setPlace,
	syncPassAlerts,
	updateForecast,
	watchIssFeed,
} from "@/iss/store";
import { togglePassAlerts } from "@/iss/toggle";
import { backgroundTaskName, refreshInBackground } from "@/reminders/background";
import { followLaunch, restartReminders, syncReminders, unfollowLaunch } from "@/reminders/store";

import { confirmed, jsonResponse, makeLaunch, schedule as scheduleOf } from "./helpers/fixtures";
import { chicago, feed, start, sydney } from "./helpers/iss";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
const key = "spacebits.iss-passes";
const hour = 60 * 60_000;
const crew = makeLaunch({ name: "Crew-12", ...confirmed("2099-01-10T12:00:00Z") });

let clock = start;
/** What the server has. */
let trajectory: unknown = feed;
let schedule: unknown[] = [crew];
const serve = jest.fn(async (url: RequestInfo | URL) =>
	jsonResponse(String(url).endsWith("/iss") ? trajectory : scheduleOf(schedule)),
);
const offline = (path: string) =>
	serve.mockImplementation(async (url) => {
		if (String(url).endsWith(path)) throw new Error("offline");
		return jsonResponse(String(url).endsWith("/iss") ? trajectory : scheduleOf(schedule));
	});
const fetched = () => serve.mock.calls.filter(([url]) => String(url).endsWith("/iss")).length;

const identifiers = (prefix: string) => [...system.held.keys()].filter((name) => name.startsWith(prefix));
const passAlerts = () => identifiers("iss-pass:").map((name) => system.held.get(name)!);
const fireTimes = () =>
	passAlerts()
		.map((request) => new Date((request.trigger as { date: number }).date).toISOString().slice(0, 16))
		.sort();
const stored = async () => JSON.parse((await AsyncStorage.getItem(key))!);

/** Waits for any calculation and any run of the alerts. */
async function settle() {
	expect(await updateForecast()).toBe(true);
	await syncPassAlerts();
}

async function watchPlace(place = chicago) {
	await issFeed.refresh();
	await setPlace(place);
	await settle();
	await setAlertsOn(true);
	await settle();
}

/** Takes hold of the search in progress. It has to be joined before the place changes, which takes a turn. */
async function searching() {
	const result = updateForecast();
	await new Promise<void>((resolve) => setImmediate(() => resolve()));
	expect(getIssState().isCalculating).toBe(true);
	return { result };
}

/** As starting the app again would: nothing held in memory but what's saved. */
function restart() {
	restartIss();
	restartReminders();
}

beforeEach(async () => {
	clock = start;
	trajectory = feed;
	schedule = [crew];
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "log").mockImplementation(() => {});
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	serve.mockReset();
	offline("/nothing");
	globalThis.fetch = serve as typeof fetch;
	restart();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
});

afterEach(async () => {
	await settle();
	await syncReminders();
	jest.restoreAllMocks();
});

describe("the saved place", () => {
	it("gets passes, kept with the place and the trajectory they came from", async () => {
		await watchPlace();

		const { place, forecast, alertsOn } = await stored();
		expect(place).toEqual(chicago);
		expect(alertsOn).toBe(true);
		expect(forecast.place).toEqual(chicago);
		expect(forecast.passes).toHaveLength(2);
		expect(forecast.loadedAt).toBe(start);
		expect(forecast.trajectory.generatedAt).toBe(Date.parse(feed.sourceGeneratedAtUtc));
		expect(console.log).toHaveBeenCalledWith(expect.stringMatching(/^ISS pass search took \d+ ms and found 2/));
	});

	it("is never sent anywhere", async () => {
		await watchPlace();
		await refreshInBackground();

		const requests = JSON.stringify(serve.mock.calls);
		expect(requests).not.toContain("41.87");
		expect(requests).not.toContain("87.62");
	});

	it("shows its passes on starting, before anything has loaded", async () => {
		await watchPlace();
		restart();

		await loadIss();

		expect(getIssState().forecast?.passes).toHaveLength(2);
	});

	it("only works them out again for a newer trajectory", async () => {
		await watchPlace();
		jest.mocked(console.log).mockClear();

		clock += hour / 10;
		await issFeed.refresh();
		await settle();
		expect(console.log).not.toHaveBeenCalled();
		expect((await stored()).forecast.loadedAt).toBe(clock);

		trajectory = { ...feed, sourceGeneratedAtUtc: "2026-12-18T17:00:00Z" };
		await issFeed.refresh();
		await settle();
		expect(console.log).toHaveBeenCalledTimes(1);
		expect(getIssState().forecast?.trajectory.generatedAt).toBe(Date.parse("2026-12-18T17:00:00Z"));
	});

	it("works them out when the trajectory arrives after the place", async () => {
		// As with nothing downloaded yet. The feed really holds what earlier tests loaded.
		const empty = jest.spyOn(issFeed, "getState").mockReturnValue({ isLoading: false, failed: true });
		offline("/iss");
		const unwatch = watchIssFeed();
		await setPlace(sydney);
		await new Promise<void>((resolve) => setImmediate(() => resolve()));
		expect(getIssState().forecast).toBeUndefined();

		empty.mockRestore();
		offline("/nothing");
		clock += 1000;
		await issFeed.refresh();

		// Waiting without asking for the calculation, which only the watcher may start here.
		await waitFor(() => expect(getIssState().forecast?.place).toEqual(sydney), { timeout: 5_000 });
		unwatch();
	});

	it("gets nothing from a search still running when the place is cleared", async () => {
		await issFeed.refresh();
		await setPlace(chicago);
		const old = await searching();

		await setPlace(undefined);
		await old.result;
		await syncPassAlerts();

		expect(getIssState().isCalculating).toBe(false);
		expect(getIssState().forecast).toBeUndefined();
		expect((await stored()).forecast).toBeUndefined();
		expect(console.log).not.toHaveBeenCalled();
	});

	it("isn't overtaken by a slow search for the place before it", async () => {
		await issFeed.refresh();
		await setPlace(chicago);
		const old = await searching();

		await setPlace(sydney);
		await settle();
		await old.result;

		expect(getIssState().forecast?.place).toEqual(sydney);
		expect((await stored()).forecast.place).toEqual(sydney);
		expect(console.log).toHaveBeenCalledTimes(1);
	});

	it("has its passes worked out again on going back to it before the other is done", async () => {
		await issFeed.refresh();
		await setPlace(chicago);
		const old = await searching();
		await setPlace(sydney);
		await setPlace(chicago);
		await settle();
		await old.result;

		expect(getIssState().forecast?.place).toEqual(chicago);
	});

	it("drops passes saved for a different place", async () => {
		await watchPlace();
		const saved = await stored();
		await AsyncStorage.setItem(key, JSON.stringify({ ...saved, place: sydney }));
		restart();

		await loadIss();

		expect(getIssState().place).toEqual(sydney);
		expect(getIssState().forecast).toBeUndefined();
	});

	it("starts empty when what was saved makes no sense", async () => {
		await AsyncStorage.setItem(key, "not json");

		await loadIss();

		expect(getIssState()).toMatchObject({ isLoaded: true, alertsOn: false });
		expect(getIssState().place).toBeUndefined();
	});
});

describe("pass alerts", () => {
	it("are set once each, 10 minutes before, on their own channel", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await watchPlace();
		await Promise.all([syncPassAlerts(), syncPassAlerts()]);

		expect(fireTimes()).toEqual(["2026-12-19T10:55", "2026-12-19T12:29"]);
		expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
		expect(passAlerts()[0].trigger).toMatchObject({ channelId: "iss-passes" });
		expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
			"iss-passes",
			expect.objectContaining({ name: "ISS passes" }),
		);
		expect(passAlerts()[0].content.title).toBe("ISS pass in 10 minutes");
		expect(getIssState().held).toHaveLength(2);
		expect(getIssState().missing).toEqual([]);
	});

	it("are planned from what's saved, and set again once on each start", async () => {
		await watchPlace();
		restart();
		notifications.scheduleNotificationAsync.mockClear();

		await syncPassAlerts();
		await syncPassAlerts();

		expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
		expect(system.held.size).toBe(2);
	});

	it("don't say how long is left without exact alarms", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.exact = false;

		await watchPlace();

		expect(passAlerts().map(({ content }) => content.title)).toEqual(["ISS pass", "ISS pass"]);
		expect(getIssState().exact).toBe(false);
	});

	it("are replaced when the place changes", async () => {
		await watchPlace();
		const before = identifiers("iss-pass:");

		await setPlace(sydney);
		await syncPassAlerts();
		expect(identifiers("iss-pass:").filter((name) => before.includes(name))).toEqual([]);
		await settle();

		expect(identifiers("iss-pass:").length).toBeGreaterThan(0);
		expect(identifiers("iss-pass:").filter((name) => before.includes(name))).toEqual([]);
	});

	it.each([
		["turning them off", () => setAlertsOn(false)],
		["clearing the place", () => setPlace(undefined)],
	])("are cancelled by %s", async (_, act) => {
		await watchPlace();

		await act();
		await settle();

		expect(system.held.size).toBe(0);
		expect((await stored()).alertsOn).toBe(false);
	});

	it("and launch reminders never cancel each other", async () => {
		await watchPlace();
		await followLaunch(crew, clock);
		await syncReminders();
		expect(identifiers("launch-reminder:")).toHaveLength(3);
		expect(identifiers("iss-pass:")).toHaveLength(2);

		restart();
		await Promise.all([syncReminders(), syncPassAlerts()]);
		expect(system.held.size).toBe(5);

		await setAlertsOn(false);
		await settle();
		expect(identifiers("launch-reminder:")).toHaveLength(3);

		await setAlertsOn(true);
		await settle();
		await unfollowLaunch(crew.id);
		await syncReminders();
		expect(identifiers("launch-reminder:")).toHaveLength(0);
		expect(identifiers("iss-pass:")).toHaveLength(2);
	});

	it("carry on past one the system refuses, say so, and try again", async () => {
		notifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error("no"));

		await watchPlace();
		expect(getIssState().missing).toHaveLength(0);
		expect(system.held.size).toBe(2);

		system.held.clear();
		notifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error("no"));
		await syncPassAlerts();
		expect(system.held.size).toBe(1);
		expect(getIssState().missing).toHaveLength(1);

		await syncPassAlerts();
		expect(system.held.size).toBe(2);
		expect(getIssState().missing).toEqual([]);
	});

	it("are left alone when storage can't be read", async () => {
		await watchPlace();
		restart();
		jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error("locked"));

		expect(await syncPassAlerts()).toBe(false);
		expect(system.held.size).toBe(2);
		expect(getIssState().unreadable).toBe(true);
	});

	it("aren't touched on the web", async () => {
		jest.replaceProperty(Platform, "OS", "web");

		await watchPlace();

		expect(getIssState().forecast?.passes).toHaveLength(2);
		expect(notifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
		expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
	});
});

describe("turning alerts on", () => {
	const buttons = () => jest.mocked(Alert.alert).mock.calls[0][2]!;

	beforeEach(async () => {
		system.reset();
		await issFeed.refresh();
		await setPlace(chicago);
		await settle();
	});

	it("asks for permission then, and not before", async () => {
		expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();

		await togglePassAlerts(true);
		await settle();

		expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
		expect(system.held.size).toBe(2);
	});

	it("stays off when permission is denied, and offers Settings", async () => {
		system.refuse();
		const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();

		await togglePassAlerts(true);

		expect(getIssState().alertsOn).toBe(false);
		expect(system.held.size).toBe(0);
		buttons()[1].onPress!();
		expect(openSettings).toHaveBeenCalled();
	});

	it("stays off when the Android channel is off", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.grant();
		system.channelOff = true;

		await togglePassAlerts(true);

		expect(getIssState().alertsOn).toBe(false);
		expect(Alert.alert).toHaveBeenCalledWith("ISS pass alerts are off", expect.any(String), expect.any(Array));
	});

	it("offers exact timing, and sets the alerts again once it's allowed", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.exact = false;

		await togglePassAlerts(true);
		await settle();
		expect(Alert.alert).toHaveBeenCalledWith("Alerts may arrive late", expect.any(String), expect.any(Array));

		buttons()[1].onPress!();
		await new Promise<void>((resolve) => setImmediate(() => resolve()));
		await settle();

		expect(passAlerts().map(({ content }) => content.title)).toEqual([
			"ISS pass in 10 minutes",
			"ISS pass in 10 minutes",
		]);
	});
});

describe("background refresh", () => {
	it("keeps the task's name, so an earlier registration still runs", () => {
		expect(backgroundTaskName).toBe("spacebits.launch-reminders");
	});

	it("doesn't download the trajectory again for six hours", async () => {
		await watchPlace();
		serve.mockClear();
		system.held.clear();

		clock += 5 * hour;
		expect(await refreshInBackground()).toBe(Success);
		expect(fetched()).toBe(0);
		expect(system.held.size).toBe(2);

		clock += 2 * hour;
		trajectory = { ...feed, sourceGeneratedAtUtc: "2026-12-18T17:00:00Z" };
		expect(await refreshInBackground()).toBe(Success);
		expect(fetched()).toBe(1);
		expect((await stored()).forecast.trajectory.generatedAt).toBe(Date.parse("2026-12-18T17:00:00Z"));
	});

	it("doesn't download it at all while alerts are off", async () => {
		await watchPlace();
		await setAlertsOn(false);
		serve.mockClear();
		clock += 7 * hour;

		expect(await refreshInBackground()).toBe(Success);
		expect(fetched()).toBe(0);
	});

	it("still sets pass alerts when the launch schedule can't be fetched", async () => {
		await watchPlace();
		await followLaunch(crew, clock);
		await syncReminders();
		system.held.clear();
		offline("/upcoming-launches");
		clock += 7 * hour;

		expect(await refreshInBackground()).toBe(Failed);

		expect(fetched()).toBe(2);
		expect(identifiers("iss-pass:")).toHaveLength(2);
	});

	it("still updates launch reminders when the trajectory can't be fetched", async () => {
		await watchPlace();
		await followLaunch(crew, clock);
		await syncReminders();
		offline("/iss");
		schedule = [{ ...crew, ...confirmed("2099-02-01T00:00:00Z") }];
		clock += 7 * hour;

		expect(await refreshInBackground()).toBe(Failed);

		const reminders = identifiers("launch-reminder:").map(
			(name) => (system.held.get(name)!.trigger as { date: number }).date,
		);
		expect(Math.min(...reminders)).toBe(Date.parse("2099-01-31T00:00Z"));
		expect(identifiers("iss-pass:")).toHaveLength(2);
		expect(launchesFeed.getState().failed).toBe(false);
	});

	it("still sets pass alerts when the saved reminders can't be read", async () => {
		await watchPlace();
		system.held.clear();
		await AsyncStorage.setItem("spacebits.launch-reminders.v2", "not json");
		restartReminders();

		expect(await refreshInBackground()).toBe(Failed);
		expect(identifiers("iss-pass:")).toHaveLength(2);
	});
});
