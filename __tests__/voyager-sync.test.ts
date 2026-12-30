import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert, Platform } from "react-native";

import { launchesFeed } from "@/api/feeds";
import { restartIss, syncPassAlerts } from "@/iss/store";
import { refreshInBackground } from "@/reminders/background";
import { followLaunch, getReminderState, restartReminders, syncReminders, unfollowLaunch } from "@/reminders/store";
import { sendPing } from "@/voyager/send";
import { getPingState, loadPing, restartPing, startPing, syncPing } from "@/voyager/store";

import { confirmed, jsonResponse, makeLaunch, schedule, uuid } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const key = "spacebits.voyager-ping";
const hour = 60 * 60_000;
const day = 24 * hour;
const seconds = 86_582.340612;
const estimate = { asOfUtc: "2026-12-25T00:00:00Z", distanceAu: 173.51, oneWayLightTimeSeconds: seconds };
const sentAt = Date.parse("2026-12-25T12:00:00Z");
const arrivesAt = sentAt + 86_582_341;
const identifier = `voyager-ping:${sentAt}`;
let clock = sentAt;

const held = () => [...system.held.keys()];
const stored = async () => JSON.parse((await AsyncStorage.getItem(key)) ?? "null");
const send = async () => {
	await sendPing(estimate);
	await syncPing();
};
/** As after the app is closed and opened again. */
const restart = async () => {
	restartPing();
	await syncPing();
};

beforeEach(async () => {
	clock = sentAt;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	restartPing();
	restartReminders();
	restartIss();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
});

afterEach(async () => {
	await syncPing();
	jest.restoreAllMocks();
});

describe("sending", () => {
	it("saves the ping and sets one alert for when it arrives, on its own channel", async () => {
		await send();

		expect(await stored()).toEqual({ sentAt, arrivesAt });
		expect(held()).toEqual([identifier]);
		expect(system.held.get(identifier)!.trigger).toMatchObject({ date: arrivesAt, channelId: "voyager-ping" });
		expect(notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
		expect(getPingState()).toMatchObject({ held: true, permitted: true });
	});

	it("asks for permission, once however often the button is pressed", async () => {
		system.permission = { status: "undetermined", granted: false, canAskAgain: true };

		await Promise.all([sendPing(estimate), sendPing(estimate)]);
		await syncPing();

		expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
		expect(held()).toEqual([identifier]);
	});

	it("makes the channel on Android", async () => {
		jest.replaceProperty(Platform, "OS", "android");

		await send();

		expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
			"voyager-ping",
			expect.objectContaining({ name: "Voyager ping" }),
		);
	});

	it("still sends when permission is refused", async () => {
		system.refuse();

		await send();

		expect(await stored()).toEqual({ sentAt, arrivesAt });
		expect(getPingState().permitted).toBe(false);
	});

	it("still sends where there are no notifications", async () => {
		jest.replaceProperty(Platform, "OS", "web");

		await send();

		expect(await stored()).toEqual({ sentAt, arrivesAt });
		expect(notifications.getPermissionsAsync).not.toHaveBeenCalled();
		expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
	});

	it("does nothing with an estimate too old to show", async () => {
		clock = Date.parse(estimate.asOfUtc) + 7 * day + 1;

		await send();

		expect(await stored()).toBeNull();
	});

	it("allows one ping at a time, and another once it has arrived", async () => {
		await send();
		clock = arrivesAt - 1;
		await send();
		expect(getPingState().ping?.sentAt).toBe(sentAt);

		// Android hasn't delivered the first alert yet.
		clock = arrivesAt + hour;
		await send();

		expect(getPingState().ping?.sentAt).toBe(clock);
		expect(held()).toEqual([`voyager-ping:${clock}`]);
	});

	it("says when the change can’t be saved, and saves it on the next check", async () => {
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("full"));

		expect(await startPing(seconds)).toBe(false);
		expect(getPingState().ping).toEqual({ sentAt, arrivesAt });
		await syncPing();

		expect(await stored()).toEqual({ sentAt, arrivesAt });
	});

	it("says nothing of an alert for a ping sent while an earlier check was still running", async () => {
		const read = notifications.getAllScheduledNotificationsAsync;
		const working = read.getMockImplementation()!;
		const gate = () => {
			let release = () => {};
			const wait = new Promise<void>((resolve) => (release = resolve));
			const hold = () => read.mockImplementationOnce(() => wait.then(working));
			return { hold, release };
		};
		// The first run reads the list twice. Hold its second read, and the first one of the run after.
		const first = gate();
		const next = gate();
		read.mockImplementationOnce(working);
		first.hold();
		next.hold();
		const earlier = syncPing();
		await new Promise((resolve) => setTimeout(resolve));

		await startPing(seconds);
		first.release();
		await earlier;

		expect(getPingState().held).toBeUndefined();
		next.release();
		await syncPing();
		expect(getPingState().held).toBe(true);
	});

	it("won’t send without knowing whether a ping is on its way", async () => {
		jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error("locked"));

		await send();

		expect(Alert.alert).toHaveBeenCalledWith("Couldn’t send the ping", "Please try again.");
		expect(await stored()).toBeNull();
	});
});

describe("after a restart", () => {
	beforeEach(send);

	it("still has the ping, and sets its alert again in case the system dropped it", async () => {
		notifications.scheduleNotificationAsync.mockClear();

		await restart();
		await syncPing();

		expect(getPingState().ping).toEqual({ sentAt, arrivesAt });
		expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
		expect(held()).toEqual([identifier]);
	});

	it("makes the Android channel again before setting the alert", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		notifications.scheduleNotificationAsync.mockClear();

		await restart();

		expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith("voyager-ping", expect.anything());
		const [made] = jest.mocked(notifications.setNotificationChannelAsync).mock.invocationCallOrder;
		const [set] = notifications.scheduleNotificationAsync.mock.invocationCallOrder;
		expect(made).toBeLessThan(set);
	});

	it.each([
		["the pending list", notifications.getAllScheduledNotificationsAsync],
		["the permission", notifications.getPermissionsAsync],
	])("offers a retry when %s can’t be read", async (_, read) => {
		system.held.clear();
		restartPing();
		read.mockRejectedValueOnce(new Error("unavailable"));

		expect(await syncPing()).toBe(false);
		expect(getPingState().held).toBe(false);

		await syncPing();
		expect(getPingState().held).toBe(true);
	});

	it("doesn’t forget a held alert because a later check failed", async () => {
		notifications.getAllScheduledNotificationsAsync.mockRejectedValueOnce(new Error("unavailable"));

		await syncPing();

		expect(getPingState().held).toBe(true);
	});

	it.each([
		[5 * 60_000, true],
		[5 * 60_000 + 1, false],
	])("after the clock is put back %d ms, keeps the ping: %s", async (back, kept) => {
		clock = sentAt - back;

		await restart();

		expect(getPingState().ping !== undefined).toBe(kept);
		expect(held()).toEqual(kept ? [identifier] : []);
		// Should it be the clock that is wrong now, the ping is still there once it is right.
		expect(await stored()).toEqual({ sentAt, arrivesAt });
	});

	it("brings a hidden ping and its alert back once the clock is right again", async () => {
		clock = sentAt - day;
		await restart();
		expect(held()).toEqual([]);

		clock = sentAt + hour;
		await send();

		expect(getPingState().ping).toEqual({ sentAt, arrivesAt });
		expect(await stored()).toEqual({ sentAt, arrivesAt });
		expect(held()).toEqual([identifier]);
	});

	it("sends again when the saved ping was sent with the clock set ahead", async () => {
		// Put right while the app is open, so the ping is already in memory.
		clock = sentAt - day;

		await send();

		expect(await stored()).toEqual({ sentAt: clock, arrivesAt: clock + 86_582_341 });
		expect(held()).toEqual([`voyager-ping:${clock}`]);
	});

	it("puts back an alert that was lost", async () => {
		system.held.clear();

		await syncPing();

		expect(held()).toEqual([identifier]);
	});

	it("says when the alert can’t be set, and tries again", async () => {
		system.held.clear();
		notifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error("refused"));
		await restart();
		expect(getPingState().held).toBe(false);

		await syncPing();

		expect(getPingState().held).toBe(true);
	});

	it("leaves an alert that is due but not yet delivered", async () => {
		clock = arrivesAt + hour;

		await restart();

		expect(held()).toEqual([identifier]);
		expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
	});

	it("keeps the ping and its alert when storage can’t be read, and reads it next time", async () => {
		jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error("locked"));

		await restart();
		expect(getPingState()).toMatchObject({ unreadable: true, isLoaded: false });
		expect(held()).toEqual([identifier]);

		await loadPing();
		expect(getPingState()).toMatchObject({ unreadable: false, ping: { sentAt, arrivesAt } });
	});

	it.each([
		"not json",
		"null",
		"[]",
		'{"sentAt":"then","arrivesAt":2}',
		`{"sentAt":${sentAt},"arrivesAt":${sentAt}}`,
	])("drops saved data that makes no sense: %s", async (value) => {
		await AsyncStorage.setItem(key, value);

		await restart();

		expect(getPingState()).toMatchObject({ isLoaded: true, ping: undefined });
		expect(held()).toEqual([]);
	});

	it("has the background task put back a lost alert", async () => {
		system.held.clear();
		restartPing();

		await refreshInBackground();

		expect(held()).toEqual([identifier]);
	});
});

describe("alongside other alerts", () => {
	const launch = makeLaunch({ name: "Crew-12", ...confirmed("2099-01-10T12:00:00Z") });

	beforeEach(async () => {
		globalThis.fetch = jest.fn(async () => jsonResponse(schedule([launch])));
		await launchesFeed.refresh();
		await send();
	});

	it("is neither cancelled nor counted by launch reminders", async () => {
		await followLaunch(launch, clock);
		await syncReminders();

		expect(held()).toHaveLength(4);
		expect(getReminderState().alerts[uuid(1)]).toHaveLength(3);

		await unfollowLaunch(uuid(1));
		await syncReminders();
		expect(held()).toEqual([identifier]);
	});

	it("is left alone by the pass alerts", async () => {
		await syncPassAlerts();

		expect(held()).toEqual([identifier]);
	});

	it("leaves their alerts alone", async () => {
		await followLaunch(launch, clock);
		await syncReminders();
		system.held.set("iss-pass:1", { identifier: "iss-pass:1", content: {}, trigger: null });

		await restart();

		expect(held()).toHaveLength(5);
	});
});
