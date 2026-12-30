import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import { Alert, Linking, Platform } from "react-native";

import { launchesFeed } from "@/api/feeds";
import { refreshInBackground } from "@/reminders/background";
import {
	followLaunch,
	getReminderState,
	restartReminders,
	syncReminders,
	unfollowLaunch,
	watchLaunchFeed,
} from "@/reminders/store";
import { toggleReminder } from "@/reminders/toggle";

import { confirmed, jsonResponse, makeLaunch, schedule, status, uuid } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const day = 24 * 60 * 60_000;
const t0 = "2099-01-10T12:00:00Z";
const crew = makeLaunch({ id: uuid(1), name: "Crew-12", ...confirmed(t0) });
/** The same launch at another time. */
const crewAt = (time: string) => ({ ...crew, ...confirmed(time) });
const untimed = { ...crew, liftoff_at: null, status: status.hold };
const key = "spacebits.launch-reminders.v2";

const load = async (...rows: unknown[]) => {
	globalThis.fetch = jest.fn(async () => jsonResponse(schedule(rows)));
	await launchesFeed.refresh();
};
const fail = async () => {
	globalThis.fetch = jest.fn(async () => {
		throw new Error("offline");
	});
	await launchesFeed.refresh();
};
/** A response that arrives now, from a schedule the backend collected `age` ago. */
const loadCollected = async (age: number, ...rows: unknown[]) => {
	const updatedAt = new Date(clock - age).toISOString();
	globalThis.fetch = jest.fn(async () => jsonResponse(schedule(rows, updatedAt)));
	await launchesFeed.refresh();
};
/** A launch that only shows how far the schedule reaches. */
const reaching = (net: string) => makeLaunch({ id: uuid(2), net });
const scheduled = () =>
	[...system.held.values()]
		.map((request) => (request.trigger as { date: number }).date)
		.sort((a, b) => a - b)
		.map((date) => new Date(date).toISOString());
const alertsBefore = (time: string) =>
	[day, 60 * 60_000, 10 * 60_000].map((before) => new Date(Date.parse(time) - before).toISOString());

let clock = Date.parse("2098-06-01T00:00Z");

beforeEach(async () => {
	clock += 60 * 60_000;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	await load(crew);
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
});

afterEach(async () => {
	await syncReminders();
	jest.restoreAllMocks();
});

async function followCrew() {
	await followLaunch(crew, clock);
	await syncReminders();
}

describe("reconciling", () => {
	it("schedules the alerts of a followed launch once", async () => {
		await followCrew();
		await Promise.all([syncReminders(), syncReminders(), syncReminders()]);

		expect(scheduled()).toEqual(alertsBefore(t0));
		expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(3);
		expect(getReminderState().alerts[uuid(1)]?.map(({ offset }) => offset)).toEqual(["24h", "1h", "10m"]);
	});

	it("honours a bell turned off while a run is in progress", async () => {
		await followLaunch(crew, clock);
		let release = () => {};
		const gate = new Promise<void>((resolve) => (release = resolve));
		notifications.getAllScheduledNotificationsAsync.mockImplementationOnce(async () => {
			await gate;
			return [];
		});
		const running = syncReminders();

		await unfollowLaunch(uuid(1));
		release();
		await running;
		await syncReminders();

		expect(system.held.size).toBe(0);
		expect(getReminderState().followed).toEqual([]);
	});

	it("reschedules when a new response moves the time", async () => {
		await followCrew();
		const unwatch = watchLaunchFeed();
		clock += 1000;

		await load(crewAt("2099-01-12T08:00:00Z"));
		await syncReminders();
		unwatch();

		expect(scheduled()).toEqual(alertsBefore("2099-01-12T08:00:00Z"));
	});

	it("cancels the alerts but keeps the bell on when the time is removed", async () => {
		await followCrew();
		clock += 1000;

		await load(untimed);
		await syncReminders();

		expect(system.held.size).toBe(0);
		expect(getReminderState().followed).toHaveLength(1);
	});

	it("never cancels on the strength of a failed load", async () => {
		await followCrew();
		clock += 1000;

		await fail();
		await syncReminders();

		expect(scheduled()).toEqual(alertsBefore(t0));
		expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
	});

	it("keeps the alerts of a launch that drops out of the feed", async () => {
		await followCrew();
		clock += 1000;

		await load(reaching("2099-01-01T00:00Z"));
		await syncReminders();

		expect(scheduled()).toEqual(alertsBefore(t0));
		expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
	});

	it("cancels the alerts of a launch that was postponed out of the feed", async () => {
		await followCrew();
		clock += 1000;

		await load(reaching("2099-02-01T00:00Z"));
		await syncReminders();

		expect(system.held.size).toBe(0);
		expect(getReminderState().followed).toMatchObject([{ id: uuid(1), moved: true }]);

		clock += 1000;
		await load(crewAt("2099-03-01T12:00:00Z"));
		await syncReminders();

		expect(scheduled()).toEqual(alertsBefore("2099-03-01T12:00:00Z"));
	});

	it("remembers followed launches across a restart, without duplicating alerts", async () => {
		await followCrew();

		restartReminders();
		await syncReminders();

		expect(getReminderState().followed.map(({ id }) => id)).toEqual([uuid(1)]);
		expect(scheduled()).toEqual(alertsBefore(t0));
	});

	it("leaves alerts alone when the saved list can't be read", async () => {
		await followCrew();
		restartReminders();
		jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error("locked"));

		expect(await syncReminders()).toBe(false);
		expect(system.held.size).toBe(3);

		expect(await syncReminders()).toBe(true);
		expect(system.held.size).toBe(3);
	});

	it("doesn't forget anything on the strength of an old response", async () => {
		await followCrew();
		// As on resuming the app long after, before the refresh has arrived.
		clock = Date.parse(t0) + 60 * day;

		await syncReminders();

		expect(getReminderState().followed).toHaveLength(1);
		clock = Date.parse("2098-07-01T00:00Z");
	});

	it("still cancels when a bell turned off can't be saved", async () => {
		await followCrew();
		jest.spyOn(Alert, "alert").mockImplementation(() => {});
		jest.mocked(AsyncStorage.setItem)
			.mockRejectedValueOnce(new Error("full"))
			.mockRejectedValueOnce(new Error("full"));

		await toggleReminder(crew);
		await syncReminders();

		expect(system.held.size).toBe(0);
		expect(Alert.alert).toHaveBeenCalledWith("Couldn’t save that change", expect.any(String));
	});

	it("forgets a launch once its time is weeks past", async () => {
		await followCrew();
		clock = Date.parse(t0) + 29 * day;
		await load();

		await syncReminders();

		expect(getReminderState().followed).toEqual([]);
		expect(JSON.parse((await AsyncStorage.getItem(key))!)).toEqual([]);
		clock = Date.parse("2098-07-01T00:00Z");
	});
});

describe("an out of date schedule", () => {
	const hour = 60 * 60_000;
	const slipped = crewAt("2099-01-12T08:00:00Z");

	async function expectUntouched() {
		expect(scheduled()).toEqual(alertsBefore(t0));
		expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
		expect(getReminderState().followed).toMatchObject([{ id: uuid(1), anchor: { time: Date.parse(t0) } }]);
		expect(getReminderState().followed[0].moved).toBeUndefined();
	}

	beforeEach(async () => {
		await followCrew();
		notifications.cancelScheduledNotificationAsync.mockClear();
		clock += 1000;
	});

	it.each([
		["a new time", [slipped]],
		["no time", [untimed]],
		["the launch gone", [reaching("2099-02-01T00:00Z")]],
	])("changes nothing, even with %s", async (_, result) => {
		await loadCollected(3 * hour, ...result);
		await syncReminders();

		await expectUntouched();
	});

	it("is corrected by the next fresh response", async () => {
		const unwatch = watchLaunchFeed();
		await loadCollected(3 * hour, reaching("2099-02-01T00:00Z"));
		await syncReminders();
		clock += 1000;

		await loadCollected(0, slipped);
		await syncReminders();
		unwatch();

		expect(scheduled()).toEqual(alertsBefore(slipped.liftoff_at!));
	});

	it("is judged when it's used, not when it arrived", async () => {
		await loadCollected(hour - 60_000, slipped);
		clock += 2 * 60_000;

		await syncReminders();

		await expectUntouched();
	});

	it("is left alone by the background task", async () => {
		const updatedAt = new Date(clock - 3 * hour).toISOString();
		globalThis.fetch = jest.fn(async () => jsonResponse(schedule([slipped], updatedAt)));

		expect(await refreshInBackground()).toBe(BackgroundTask.BackgroundTaskResult.Success);

		await expectUntouched();
	});

	it("forgets nothing", async () => {
		clock = Date.parse(t0) + 29 * day;
		await loadCollected(3 * hour);
		await syncReminders();

		expect(getReminderState().followed).toHaveLength(1);
		clock = Date.parse("2098-07-01T00:00Z");
	});
});

describe("turning a bell on from an out of date schedule", () => {
	const hour = 60 * 60_000;

	beforeEach(async () => {
		jest.spyOn(Alert, "alert").mockImplementation(() => {});
		await loadCollected(3 * hour, crew);
	});

	it("follows the launch, but sets nothing until the schedule is current", async () => {
		const unwatch = watchLaunchFeed();
		await toggleReminder(crew);
		await syncReminders();

		expect(getReminderState().followed).toMatchObject([{ id: uuid(1) }]);
		expect(system.held.size).toBe(0);
		expect(Alert.alert).toHaveBeenCalledTimes(1);
		expect(Alert.alert).toHaveBeenCalledWith(
			"Schedule is out of date",
			expect.stringContaining("no alerts are set yet"),
		);

		clock += 1000;
		await load(crew);
		await syncReminders();
		unwatch();

		expect(scheduled()).toEqual(alertsBefore(t0));
	});

	it("says nothing when turning the bell off again", async () => {
		await toggleReminder(crew);
		jest.mocked(Alert.alert).mockClear();

		await toggleReminder(crew);
		await syncReminders();

		expect(system.held.size).toBe(0);
		expect(Alert.alert).not.toHaveBeenCalled();
	});
});

describe("a saved list that can't be read", () => {
	const probe = makeLaunch({ id: uuid(2), name: "Europa", ...confirmed("2099-02-10T12:00:00Z") });

	beforeEach(() => jest.spyOn(Alert, "alert").mockImplementation(() => {}));

	async function damage(value: string) {
		await load(crew, probe);
		await followCrew();
		restartReminders();
		await AsyncStorage.setItem(key, value);
		jest.mocked(notifications.cancelScheduledNotificationAsync).mockClear();
	}

	it.each(["not json", '{"id":1}', '[{"id":1,"title":"Crew-12","seenAt":0}]'])(
		"is left alone, along with the alerts: %s",
		async (value) => {
			await damage(value);

			expect(await syncReminders()).toBe(false);
			expect(await refreshInBackground()).toBe(BackgroundTask.BackgroundTaskResult.Failed);

			expect(await AsyncStorage.getItem(key)).toBe(value);
			expect(scheduled()).toEqual(alertsBefore(t0));
			expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
		},
	);

	it("is replaced when a bell is pressed, keeping a copy and the alerts already set", async () => {
		await damage("not json");

		await toggleReminder(probe);
		await syncReminders();

		expect(await AsyncStorage.getItem(`${key}.unreadable`)).toBe("not json");
		expect(getReminderState().followed.map(({ id }) => id)).toEqual([uuid(1), uuid(2)]);
		expect(system.held.size).toBe(6);
		expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
		expect(Alert.alert).toHaveBeenCalledWith("Saved reminders couldn’t be read", expect.any(String));
	});

	it("doesn't turn off a bell that only looked off", async () => {
		await damage("not json");

		await toggleReminder(crew);
		await syncReminders();

		expect(getReminderState().followed.map(({ id }) => id)).toEqual([uuid(1)]);
		expect(scheduled()).toEqual(alertsBefore(t0));
		await toggleReminder(crew);
		await syncReminders();
		expect(system.held.size).toBe(0);
	});
});

describe("background refresh", () => {
	const { Success, Failed } = BackgroundTask.BackgroundTaskResult;

	it("picks up a slip", async () => {
		await followCrew();
		clock += 1000;
		globalThis.fetch = jest.fn(async () => jsonResponse(schedule([crewAt("2099-02-01T00:00:00Z")])));

		expect(await refreshInBackground()).toBe(Success);
		expect(scheduled()).toEqual(alertsBefore("2099-02-01T00:00:00Z"));
	});

	it("leaves alerts alone when the schedule can't be fetched", async () => {
		await followCrew();
		globalThis.fetch = jest.fn(async () => jsonResponse({}, 500));

		expect(await refreshInBackground()).toBe(Failed);
		expect(scheduled()).toEqual(alertsBefore(t0));
	});

	it("doesn't fetch when nothing is followed", async () => {
		globalThis.fetch = jest.fn();

		expect(await refreshInBackground()).toBe(Success);
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});
});

describe("turning a bell on", () => {
	beforeEach(() => {
		system.reset();
		jest.spyOn(Alert, "alert").mockImplementation(() => {});
	});

	const buttons = () => jest.mocked(Alert.alert).mock.calls[0][2]!;

	it("asks for permission then, and not before", async () => {
		await syncReminders();
		expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();

		await toggleReminder(crew);

		expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
		expect(getReminderState().followed).toHaveLength(1);
	});

	it("stays off when permission is denied, and offers Settings", async () => {
		system.refuse();
		const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();

		await toggleReminder(crew);
		await toggleReminder(crew);

		expect(getReminderState().followed).toEqual([]);
		expect(system.held.size).toBe(0);
		// The second time, the system won't prompt, so only the explanation appears.
		expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
		expect(Alert.alert).toHaveBeenCalledTimes(2);
		buttons()[1].onPress!();
		expect(openSettings).toHaveBeenCalled();
	});

	it("creates the Android channel before asking", async () => {
		jest.replaceProperty(Platform, "OS", "android");

		await toggleReminder(crew);
		await syncReminders();

		expect(notifications.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(
			notifications.requestPermissionsAsync.mock.invocationCallOrder[0],
		);
		expect([...system.held.values()][0].trigger).toMatchObject({ channelId: "launch-reminders" });
	});

	it("stays off when the Android channel is off, and says so", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.grant();
		system.channelOff = true;

		await toggleReminder(crew);
		await syncReminders();

		expect(getReminderState().followed).toEqual([]);
		expect(getReminderState().channelOff).toBe(true);
		expect(Alert.alert).toHaveBeenCalledWith("Launch reminders are off", expect.any(String), expect.any(Array));
	});

	it("still schedules without exact alarms, and offers to allow them", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.exact = false;

		await toggleReminder(crew);
		await syncReminders();

		expect(system.held.size).toBe(3);
		expect(Alert.alert).toHaveBeenCalledWith("Alerts may arrive late", expect.any(String), expect.any(Array));

		notifications.scheduleNotificationAsync.mockClear();
		buttons()[1].onPress!();
		await new Promise<void>((resolve) => setImmediate(() => resolve()));
		await syncReminders();

		expect(notifications.requestExactAlarmPermissionsAsync).toHaveBeenCalled();
		// Exact timing only applies to alarms set after it was allowed.
		expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(3);
		expect(getReminderState().exact).toBe(true);
	});
});
