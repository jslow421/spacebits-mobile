// Upgrading over what the version before Launch Library 2 left on a phone: its saved list, and alerts the
// system is still holding.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import { Alert } from "react-native";

import { launchesFeed, legacyLaunchesFeed } from "@/api/feeds";
import type { Launch, LegacyLaunch } from "@/api/models";
import { formatDayAndTime } from "@/lib/format";
import { refreshInBackground } from "@/reminders/background";
import {
	followLaunch,
	getReminderState,
	replaceReminder,
	restartReminders,
	syncReminders,
	unfollowLaunch,
	watchLaunchFeed,
} from "@/reminders/store";
import { toggleReminder } from "@/reminders/toggle";

import { confirmed, jsonResponse, makeLaunch, makeLegacyLaunch, schedule, uuid } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({
	...jest.requireActual("expo-router"),
	router: { navigate: (href: unknown) => mockNavigate(href) },
}));

const { system } = notifications;
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const oldKey = "spacebits.launch-reminders";
const newKey = "spacebits.launch-reminders.v2";
const t0 = "2099-01-10T12:00:00Z";

const crew = makeLegacyLaunch({ id: 41, name: "Crew-12", t0, sort_date: String(Date.parse(t0) / 1000) });
/** The same flight on the new schedule, which nothing but the person can say. */
const newCrew = makeLaunch({ id: uuid(1), name: "Crew-12", ...confirmed(t0) });

let clock = Date.parse("2098-06-01T00:00:00Z");
/** What each route answers, or the status or error it fails with. */
let legacyAnswer: LegacyLaunch[] | number | Error;
let newAnswer: Launch[] | number | Error;

function answer(body: unknown) {
	if (body instanceof Error) throw body;
	return typeof body === "number" ? jsonResponse({}, body) : undefined;
}

function serve() {
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		String(url).endsWith("/upcomingLaunches")
			? (answer(legacyAnswer) ?? jsonResponse({ launches: { result: legacyAnswer } }))
			: (answer(newAnswer) ?? jsonResponse(schedule(newAnswer as Launch[]))),
	);
}

/** Leaves the phone as the old version did: an entry per followed launch, and its three alerts. */
async function installOld(...entries: { id: number; title: string; time: number; seenAt?: number }[]) {
	await AsyncStorage.setItem(
		oldKey,
		JSON.stringify(
			entries.map(({ id, title, time, seenAt = clock }) => ({
				id,
				title,
				anchor: { time, kind: "liftoff" },
				seenAt,
			})),
		),
	);
	for (const { id, title, time } of entries) {
		for (const [offset, before, label] of [
			["24h", day, "24 hours"],
			["1h", hour, "1 hour"],
			["10m", 10 * minute, "10 minutes"],
		] as const) {
			const fireAt = time - before;
			const body = `Liftoff is scheduled in ${label}: ${formatDayAndTime(time)}.`;
			await notifications.scheduleNotificationAsync({
				identifier: `launch-reminder:${id}:${offset}`,
				content: {
					title,
					body,
					data: {
						fireAt,
						launchId: id,
						signature: JSON.stringify([fireAt, title, body, true]),
						anchor: { time, kind: "liftoff" },
					},
				},
				trigger: { type: "date", date: fireAt } as never,
			});
		}
	}
	notifications.scheduleNotificationAsync.mockClear();
}

const upgrade = () => installOld({ id: 41, title: "Crew-12", time: Date.parse(t0) });
const heldIds = () => [...system.held.keys()].sort();
const alertIds = (id: number | string) => ["10m", "1h", "24h"].map((offset) => `launch-reminder:${id}:${offset}`);
const stored = async (key: string) => JSON.parse((await AsyncStorage.getItem(key)) ?? "null");
const settle = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

/** A run of the app: it starts with nothing in memory, then loads the old schedule. */
async function runApp() {
	restartReminders();
	const unwatch = watchLaunchFeed();
	await syncReminders();
	await legacyLaunchesFeed.refresh();
	await syncReminders();
	unwatch();
}

beforeEach(async () => {
	clock += 24 * hour;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	legacyAnswer = [crew];
	newAnswer = [newCrew];
	serve();
	await launchesFeed.refresh();
	await legacyLaunchesFeed.refresh();
	clock += hour;
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
	mockNavigate.mockClear();
});

afterEach(async () => {
	await syncReminders();
	jest.restoreAllMocks();
});

describe("upgrading with alerts pending", () => {
	beforeEach(upgrade);

	it("keeps the old reminder and its alerts, once each, over two runs", async () => {
		const saved = await stored(oldKey);

		for (let run = 0; run < 2; run++) {
			await runApp();
			clock += hour;

			expect(heldIds()).toEqual(alertIds(41));
			expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
			expect(getReminderState().legacy).toMatchObject(
				saved.map(({ id, title, anchor }: LegacyLaunch & { title: string; anchor: object }) => ({
					id,
					title,
					anchor,
				})),
			);
			expect(getReminderState().followed).toEqual([]);
		}
		// The new schedule lists the same flight, which gets nothing without being asked for.
		await launchesFeed.refresh();
		await syncReminders();
		expect(heldIds()).toEqual(alertIds(41));
	});

	it("leaves the old list in the form the old version reads", async () => {
		await runApp();

		const [entry] = await stored(oldKey);
		expect(entry).toMatchObject({ id: 41, title: "Crew-12", anchor: { kind: "liftoff" } });
		expect(await stored(newKey)).toEqual([]);
	});

	it("moves old alerts with the old schedule", async () => {
		legacyAnswer = [{ ...crew, t0: "2099-01-12T08:00:00Z" }];

		await runApp();

		expect(heldIds()).toEqual(alertIds(41));
		expect((system.held.get("launch-reminder:41:10m")!.trigger as { date: number }).date).toBe(
			Date.parse("2099-01-12T07:50:00Z"),
		);
	});

	it("never matches an old reminder by name or time", async () => {
		legacyAnswer = [];
		await runApp();
		await launchesFeed.refresh();
		await syncReminders();

		expect(getReminderState().legacy).toHaveLength(1);
		expect(getReminderState().followed).toEqual([]);
		expect(heldIds()).toEqual(alertIds(41));
	});

	it.each([
		["offline", new Error("offline")],
		["answering with an error", 500],
	])("changes nothing on a first run with the old schedule %s", async (_, failure) => {
		legacyAnswer = failure;

		await runApp();

		expect(heldIds()).toEqual(alertIds(41));
		expect(getReminderState().legacy).toHaveLength(1);
		expect(getReminderState().legacy[0].paused).toBeUndefined();
	});

	it("pauses alerts once the old schedule has been failing for a day, keeping the follow", async () => {
		await runApp();
		legacyAnswer = 404;
		clock += hour;
		await runApp();
		expect(heldIds()).toEqual(alertIds(41));
		clock += day;

		await runApp();

		expect(heldIds()).toEqual([]);
		expect(getReminderState().legacy).toMatchObject([{ id: 41, paused: true }]);
		expect((await stored(oldKey))[0]).toMatchObject({ id: 41, paused: true });
		// And it stays paused through a restart before the old schedule has been asked again.
		restartReminders();
		await syncReminders();
		expect(heldIds()).toEqual([]);

		legacyAnswer = [crew];
		await runApp();

		expect(heldIds()).toEqual(alertIds(41));
		expect(getReminderState().legacy[0].paused).toBeUndefined();
		expect((await stored(oldKey))[0].failingSince).toBeUndefined();
	});

	it("fails the background task for a missed old schedule only while its alerts are on", async () => {
		const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
		await runApp();
		legacyAnswer = 404;
		await legacyLaunchesFeed.refresh();

		expect(await refreshInBackground()).toBe(Failed);
		expect(heldIds()).toEqual(alertIds(41));

		clock += day + hour;
		expect(await refreshInBackground()).toBe(Success);
		expect(heldIds()).toEqual([]);
	});

	it("doesn't pause for being offline, however long", async () => {
		await runApp();
		legacyAnswer = new Error("offline");
		clock += 30 * day;

		await runApp();

		expect(heldIds()).toEqual(alertIds(41));
	});

	it("recovers on the next run when the system refuses to reschedule", async () => {
		notifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error("busy"));
		legacyAnswer = [{ ...crew, t0: "2099-01-12T08:00:00Z" }];

		await runApp();
		await syncReminders();

		expect(heldIds()).toEqual(alertIds(41));
	});

	it("loses nothing when a write fails part way", async () => {
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("full"));

		await runApp();
		await runApp();

		expect(getReminderState().legacy).toHaveLength(1);
		expect(heldIds()).toEqual(alertIds(41));
	});

	it("is looked after by the background task, which fetches the old schedule only for old reminders", async () => {
		legacyAnswer = [{ ...crew, t0: "2099-01-12T08:00:00Z" }];

		expect(await refreshInBackground()).toBe(BackgroundTask.BackgroundTaskResult.Success);

		expect(jest.mocked(fetch).mock.calls.map(([url]) => String(url))).toEqual([
			expect.stringMatching(/\/upcomingLaunches$/),
		]);
		expect(heldIds()).toEqual(alertIds(41));

		await unfollowLaunch(41);
		await syncReminders();
		jest.mocked(fetch).mockClear();
		await refreshInBackground();
		expect(fetch).not.toHaveBeenCalled();
		expect(heldIds()).toEqual([]);
	});
});

describe("upgrading long after the old version last read the schedule", () => {
	beforeEach(() => installOld({ id: 41, title: "Crew-12", time: Date.parse(t0), seenAt: clock - 2 * day }));

	it.each([
		["answering with an error", 500],
		["answering with something else", 404],
	])("pauses nothing on a first failure, with the old schedule %s", async (_, failure) => {
		legacyAnswer = failure;

		await runApp();

		expect(heldIds()).toEqual(alertIds(41));
		expect(notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
		expect((await stored(oldKey))[0]).toMatchObject({ id: 41, failingSince: clock });
		expect((await stored(oldKey))[0].paused).toBeUndefined();
	});

	it("starts the day over after a good answer", async () => {
		legacyAnswer = 500;
		await runApp();
		legacyAnswer = [crew];
		clock += 23 * hour;
		await runApp();
		expect((await stored(oldKey))[0].failingSince).toBeUndefined();

		legacyAnswer = 500;
		clock += 2 * hour;
		await runApp();

		expect(heldIds()).toEqual(alertIds(41));
		expect(getReminderState().legacy[0]).toMatchObject({ failingSince: clock });
	});

	it("doesn't pause on a failure remembered by an app that was put away, before it has asked again", async () => {
		legacyAnswer = 500;
		await runApp();
		clock += 2 * day;

		// What resuming does first: a sync with the old answer still in memory.
		await syncReminders();

		expect(heldIds()).toEqual(alertIds(41));
		expect(getReminderState().legacy[0].paused).toBeUndefined();

		legacyAnswer = [crew];
		await legacyLaunchesFeed.refresh();
		await syncReminders();
		expect(getReminderState().legacy[0].failingSince).toBeUndefined();
		expect(heldIds()).toEqual(alertIds(41));
	});
});

describe("replacing an old reminder", () => {
	const replace = async () => {
		await replaceReminder(41, newCrew, clock);
		await syncReminders();
	};

	beforeEach(async () => {
		await upgrade();
		await launchesFeed.refresh();
		await runApp();
	});

	it("moves the alerts to the UUID, with none left over", async () => {
		await replace();

		expect(heldIds()).toEqual(alertIds(uuid(1)));
		expect(await stored(oldKey)).toEqual([]);
		expect(await stored(newKey)).toMatchObject([{ id: uuid(1) }]);
		expect((await stored(newKey))[0].replaces).toBeUndefined();

		await runApp();
		expect(getReminderState().legacy).toEqual([]);
		expect(heldIds()).toEqual(alertIds(uuid(1)));
	});

	it("finishes the job on the next run when removing the old one can't be saved", async () => {
		const write = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
		jest.mocked(AsyncStorage.setItem).mockImplementation((key, value) =>
			key === oldKey ? Promise.reject(new Error("full")) : write(key, value),
		);
		await replace();
		expect(await stored(oldKey)).toHaveLength(1);
		expect(heldIds()).toEqual(alertIds(uuid(1)));

		jest.mocked(AsyncStorage.setItem).mockImplementation(write);
		await runApp();

		expect(getReminderState().legacy).toEqual([]);
		expect(await stored(oldKey)).toEqual([]);
		expect(heldIds()).toEqual(alertIds(uuid(1)));
	});

	it("keeps the old one when nothing at all can be saved", async () => {
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("full"));
		expect(await replaceReminder(41, newCrew, clock)).toBe(false);
		await settle();
		await syncReminders();

		await runApp();

		// The queued sync saved it once there was room. Either way there is one set of alerts.
		expect(heldIds()).toEqual(alertIds(uuid(1)));
		expect(getReminderState().legacy).toEqual([]);
	});

	it("keeps the alerts of a launch already followed, even from an out of date schedule", async () => {
		await followLaunch(newCrew, clock);
		await syncReminders();
		expect(system.held.size).toBe(6);

		await replaceReminder(41, newCrew, clock, { isOutdated: true });
		await syncReminders();

		expect(heldIds()).toEqual(alertIds(uuid(1)));
	});

	it("never saves it in neither list when replaced while another write is under way", async () => {
		const write = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
		const kept: boolean[] = [];
		let replacing: Promise<boolean> | undefined;
		jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => {
			await write(key, value);
			// The person confirms a Replace between the two writes of an earlier save.
			if (key === newKey && !replacing) {
				replacing = replaceReminder(41, newCrew, clock);
				await settle();
			}
			const [old, current] = await Promise.all([stored(oldKey), stored(newKey)]);
			kept.push(old.length + current.length > 0);
		});

		await syncReminders();
		await replacing;
		await syncReminders();
		jest.mocked(AsyncStorage.setItem).mockImplementation(write);

		expect(kept.length).toBeGreaterThan(3);
		expect(kept).not.toContain(false);
		expect(await stored(oldKey)).toEqual([]);
		expect(await stored(newKey)).toMatchObject([{ id: uuid(1) }]);
		expect(heldIds()).toEqual(alertIds(uuid(1)));
	});

	it("is asked about before a second follow could double the alerts", async () => {
		await toggleReminder(newCrew);
		await syncReminders();

		expect(getReminderState().followed).toEqual([]);
		expect(heldIds()).toEqual(alertIds(41));
		const [title, , buttons] = jest.mocked(Alert.alert).mock.calls[0];
		expect(title).toBe("Is this one of your old reminders?");

		buttons![2].onPress!();
		expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/launches/[id]", params: { id: uuid(1) } });
		expect(getReminderState().followed).toEqual([]);

		buttons![1].onPress!();
		await settle();
		await syncReminders();
		expect(getReminderState().followed).toMatchObject([{ id: uuid(1) }]);
		expect(getReminderState().legacy).toHaveLength(1);
		expect(system.held.size).toBe(6);
	});
});
