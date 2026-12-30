import AsyncStorage from "@react-native-async-storage/async-storage";
import { router as appRouter } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Alert, Platform } from "react-native";

import { launchesFeed } from "@/api/feeds";
import { getReminderState, restartReminders } from "@/reminders/store";

import {
	confirmed,
	jsonResponse,
	makeLaunch,
	makeLegacyLaunch,
	precision,
	schedule,
	status,
	uuid,
} from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const launches = [
	makeLaunch({ id: uuid(1), name: "Crew-12", ...confirmed("2099-01-05T12:00:00Z") }),
	makeLaunch({ id: uuid(2), name: "Transporter-20", ...confirmed("2099-02-01T12:00:00Z") }),
	makeLaunch({
		id: uuid(3),
		name: "Neutron",
		status: status.hold,
		net: "2099-07-01T00:00:00Z",
		net_precision: precision.day,
	}),
];
const oldCrew = makeLegacyLaunch({ id: 41, name: "Old Crew", t0: "2099-01-05T12:00:00Z" });
let legacy = [oldCrew];

const respondWith = (rows: unknown[]) => {
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		String(url).endsWith("/upcomingLaunches")
			? jsonResponse({ launches: { result: legacy } })
			: jsonResponse(schedule(rows)),
	);
};
const bell = (name: string) => screen.getByRole("switch", { name: `Reminders for ${name}` });
const tap = (launchId: string | number, date = 1) =>
	({
		actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
		notification: {
			date,
			request: { identifier: `launch-reminder:${launchId}:1h`, content: { data: { launchId } } },
		},
	}) as never;

let clock = Date.now();

beforeEach(async () => {
	clock += 60 * 60_000;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	legacy = [oldCrew];
	respondWith(launches);
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
});

afterEach(() => jest.restoreAllMocks());

describe("bells on the launches screen", () => {
	it("turns on and off without opening the launch", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Crew-12");

		for (const name of ["Crew-12", "Transporter-20", "Neutron"]) {
			expect(bell(name)).not.toBeChecked();
			await fireEvent.press(bell(name));
			await waitFor(() => expect(bell(name)).toBeChecked());
		}
		await fireEvent.press(bell("Neutron"));
		await waitFor(() => expect(bell("Neutron")).not.toBeChecked());

		expect(router.getPathname()).toBe("/launches");
		await waitFor(() => expect(system.held.size).toBe(6));
	});

	it("stays off when permission is denied", async () => {
		system.refuse();
		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Crew-12");

		await fireEvent.press(bell("Crew-12"));

		await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
		expect(bell("Crew-12")).not.toBeChecked();
	});

	it("doesn't ask for permission just by opening the app", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Crew-12");

		expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
	});

	it("has none once the time has passed", async () => {
		respondWith([makeLaunch({ name: "Crew-12", ...confirmed("2020-01-01T00:00:00Z") })]);

		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Crew-12");

		expect(screen.queryByRole("switch")).not.toBeOnTheScreen();
	});

	it("has none on the web", async () => {
		jest.replaceProperty(Platform, "OS", "web");

		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Crew-12");

		expect(screen.queryAllByRole("switch")).toEqual([]);
		expect(notifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
		expect(notifications.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
	});
});

describe("reminders on the launch screen", () => {
	const open = async (id: number) => {
		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(id)}` });
		await screen.findByText("Share launch");
	};
	const turnOn = async (name: string) => {
		await fireEvent.press(bell(name));
		await waitFor(() => expect(bell(name)).toBeChecked());
	};

	it("lists the alerts that are set", async () => {
		await open(1);

		await turnOn("Crew-12");

		expect(await screen.findByText("Alerts set before liftoff:")).toBeOnTheScreen();
		expect(screen.getByText(/^24 hours before · .*Jan 4/)).toBeOnTheScreen();
		expect(screen.getByText(/^1 hour before · .*Jan 5/)).toBeOnTheScreen();
		expect(screen.getByText(/^10 minutes before · .*Jan 5/)).toBeOnTheScreen();
	});

	it("says alerts wait for a confirmed time while a launch is on hold", async () => {
		await open(3);

		await turnOn("Neutron");

		expect(await screen.findByText(/^This launch is on hold, so no alerts are set\./)).toBeOnTheScreen();
		expect(system.held.size).toBe(0);
	});

	it("says when notifications have since been turned off", async () => {
		await open(1);
		await turnOn("Crew-12");

		system.refuse();
		system.permission = system.answer;
		await act(() => jest.advanceTimersByTimeAsync(6 * 60_000));

		expect(await screen.findByText(/^Notifications are turned off/)).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Open Settings" })).toBeOnTheScreen();
	});

	it("says when the Android channel has been turned off", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		await open(1);
		await turnOn("Crew-12");

		system.channelOff = true;
		await act(() => jest.advanceTimersByTimeAsync(6 * 60_000));

		expect(await screen.findByText(/^“Launch reminders” notifications are turned off/)).toBeOnTheScreen();
		expect(screen.queryByText(/^Alerts set before/)).not.toBeOnTheScreen();
	});

	it("warns that alerts may be late without exact alarms", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.exact = false;
		await open(1);

		await turnOn("Crew-12");
		await fireEvent.press(await screen.findByRole("button", { name: "Allow exact timing" }));

		await waitFor(() => expect(screen.queryByText(/^Alerts may arrive late/)).not.toBeOnTheScreen());
	});

	it("still shows and stops a reminder for a launch that has left the feed", async () => {
		await AsyncStorage.setItem(
			"spacebits.launch-reminders.v2",
			JSON.stringify([
				{
					id: uuid(9),
					title: "Europa",
					// Later than everything listed, so the schedule says nothing about it.
					anchor: { time: Date.parse("2099-09-01T00:00Z"), kind: "liftoff" },
					seenAt: Date.now(),
				},
			]),
		);
		system.grant();

		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(9)}` });

		expect(await screen.findByText("Europa")).toBeOnTheScreen();
		expect(await screen.findByText(/^24 hours before/)).toBeOnTheScreen();
		expect(screen.getByText(/^A change to this launch’s time can’t be seen/)).toBeOnTheScreen();
		expect(screen.queryByText(/alerts move once the app has refreshed/)).not.toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Turn off" }));

		expect(await screen.findByText("This launch is no longer on the schedule.")).toBeOnTheScreen();
		await waitFor(() => expect(system.held.size).toBe(0));
	});
});

describe("followed launches that aren't in the feed", () => {
	const save = (...entries: object[]) =>
		AsyncStorage.setItem("spacebits.launch-reminders.v2", JSON.stringify(entries));
	const entry = (id: number, title: string, iso: string) => ({
		id: uuid(id),
		title,
		anchor: { time: Date.parse(iso), kind: "liftoff" },
		seenAt: Date.now(),
	});

	it("are listed with what will happen, and can be turned off", async () => {
		respondWith([...launches, makeLaunch({ id: uuid(4), name: "Last", net: "2099-06-01T00:00:00Z" })]);
		await save(entry(8, "Europa", "2099-03-01T00:00Z"), entry(9, "Titan", "2099-09-01T00:00Z"));
		system.grant();

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Reminders not in the schedule")).toBeOnTheScreen();
		expect(await screen.findByText(/^Moved or pulled from the schedule/)).toBeOnTheScreen();
		expect(await screen.findByText(/^Alerts stay set for liftoff at the time last listed/)).toBeOnTheScreen();
		await waitFor(() => expect(system.held.size).toBe(3));

		await fireEvent.press(screen.getByRole("button", { name: "Turn off reminders for Titan" }));
		await fireEvent.press(screen.getByRole("button", { name: "Turn off reminders for Europa" }));

		await waitFor(() => expect(screen.queryByText("Reminders not in the schedule")).not.toBeOnTheScreen());
		await waitFor(() => expect(system.held.size).toBe(0));
	});

	it("leave out one that has flown, without forgetting it", async () => {
		// Recent enough to still be stored.
		const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString();
		const flown = entry(8, "Europa", lastWeek);
		// Moved ones stay listed even though their old time has gone by.
		const moved = { ...entry(9, "Titan", "2020-01-01T00:00Z"), moved: true };
		await save(flown, moved);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Titan")).toBeOnTheScreen();
		expect(screen.queryByText("Europa")).not.toBeOnTheScreen();
		expect(getReminderState().followed.map(({ id }) => id)).toContain(uuid(8));
	});

	it("says on the launch screen that a moved launch has no alerts", async () => {
		respondWith([makeLaunch({ id: uuid(4), net: "2099-06-01T00:00:00Z" })]);
		await save(entry(8, "Europa", "2099-03-01T00:00Z"));
		system.grant();

		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(8)}` });

		expect(await screen.findByText(/^This launch was moved or pulled/)).toBeOnTheScreen();
		expect(screen.queryByText(/before ·/)).not.toBeOnTheScreen();
		expect(system.held.size).toBe(0);
	});
});

describe("tapping an alert", () => {
	it("opens the launch while the app is running", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/people" });
		await waitFor(() => expect(system.listeners.size).toBe(1));

		await act(() => system.listeners.forEach((listener) => listener(tap(uuid(2)))));

		expect(router.getPathname()).toBe(`/launches/${uuid(2)}`);
		expect(notifications.clearLastNotificationResponse).toHaveBeenCalled();
		// The schedule is underneath, so there's a way back to it.
		await act(() => appRouter.back());
		expect(router.getPathname()).toBe("/launches");
	});

	it("opens the launch from a cold start, and only that once", async () => {
		system.lastResponse = tap(uuid(1), 2);

		const first = await renderRouter("./src/app", { initialUrl: "/" });
		await waitFor(() => expect(first.getPathname()).toBe(`/launches/${uuid(1)}`));
		expect(system.lastResponse).toBeNull();
		await first.unmount();

		const second = await renderRouter("./src/app", { initialUrl: "/" });
		await screen.findByText("Launches before morning");
		expect(second.getPathname()).toBe("/tonight");
	});

	it("shows alerts while the app is open", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Crew-12");
		const behavior = await system.handler!.handleNotification({} as never);

		expect(behavior).toMatchObject({ shouldShowBanner: true, shouldPlaySound: true });
	});
});

describe("reminders from the old schedule", () => {
	const save = () =>
		AsyncStorage.setItem(
			"spacebits.launch-reminders",
			JSON.stringify([
				{
					id: 41,
					title: "Old Crew",
					anchor: { time: Date.parse("2099-01-05T12:00:00Z"), kind: "liftoff" },
					seenAt: Date.now(),
				},
			]),
		);
	const heldIds = () => [...system.held.keys()].sort();
	const alertIds = (id: number | string) => ["10m", "1h", "24h"].map((offset) => `launch-reminder:${id}:${offset}`);
	/** Presses the button that goes ahead in the last alert shown. */
	const answer = async (text: string) => {
		const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)![2]!;
		await act(async () => buttons.find((button) => button.text === text)!.onPress!());
	};

	beforeEach(async () => {
		await save();
		system.grant();
	});

	it("are listed apart, with what they're still set to do", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Reminders from the old schedule")).toBeOnTheScreen();
		expect(await screen.findByText(/^Liftoff was last listed for .*3 alerts are still set\.$/)).toBeOnTheScreen();
		expect(bell("Crew-12")).not.toBeChecked();

		await fireEvent.press(screen.getByRole("button", { name: "Turn off reminders for Old Crew" }));

		await waitFor(() => expect(screen.queryByText("Reminders from the old schedule")).not.toBeOnTheScreen());
		await waitFor(() => expect(system.held.size).toBe(0));
	});

	it("can be turned off while the new schedule can't be loaded", async () => {
		await launchesFeed.refresh();
		jest.spyOn(console, "warn").mockImplementation(() => {});
		globalThis.fetch = jest.fn(async () => {
			throw new Error("offline");
		});

		await renderRouter("./src/app", { initialUrl: "/launches" });
		await fireEvent.press(await screen.findByRole("button", { name: "Turn off reminders for Old Crew" }));

		await waitFor(() => expect(getReminderState().legacy).toEqual([]));
	});

	it("opens its own screen from an old alert, and moves to the launch the person picks", async () => {
		system.lastResponse = tap(41, 3);

		const router = await renderRouter("./src/app", { initialUrl: "/" });

		expect(await screen.findByText("This reminder was saved from the old launch schedule.")).toBeOnTheScreen();
		expect(router.getPathname()).toBe("/launches/41");
		await fireEvent.press(await screen.findByRole("button", { name: "Replace with Transporter-20" }));
		expect(getReminderState().legacy).toHaveLength(1);

		await answer("Replace");

		await waitFor(() => expect(heldIds()).toEqual(alertIds(uuid(2))));
		expect(getReminderState().legacy).toEqual([]);
		expect(router.getPathname()).toBe(`/launches/${uuid(2)}`);
		expect(bell("Transporter-20")).toBeChecked();
		expect(screen.queryByText("This link has expired")).not.toBeOnTheScreen();
	});

	it("says that it was turned off from its own screen", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/launches/41" });

		await fireEvent.press(await screen.findByRole("button", { name: "Turn off reminders for Old Crew" }));

		expect(await screen.findByText("Reminder turned off")).toBeOnTheScreen();
		expect(screen.getByText("Alerts for “Old Crew” are off.")).toBeOnTheScreen();
		expect(screen.queryByText("This link has expired")).not.toBeOnTheScreen();
		expect(router.getPathname()).toBe("/launches/41");
		await waitFor(() => expect(system.held.size).toBe(0));
	});

	it("can be replaced from a launch's screen", async () => {
		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(1)}` });

		await fireEvent.press(await screen.findByRole("button", { name: "Replace “Old Crew”" }));
		await answer("Replace");

		await waitFor(() => expect(heldIds()).toEqual(alertIds(uuid(1))));
		expect(bell("Crew-12")).toBeChecked();
		expect(screen.queryByText("Old reminders")).not.toBeOnTheScreen();
	});

	it("warns that there will be no alerts when the replacement has no confirmed time", async () => {
		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(3)}` });

		await fireEvent.press(await screen.findByRole("button", { name: "Replace “Old Crew”" }));

		expect(Alert.alert).toHaveBeenLastCalledWith(
			"Replace this reminder?",
			expect.stringContaining("no confirmed time yet"),
			expect.any(Array),
		);
		expect(getReminderState().legacy).toHaveLength(1);
	});

	it("makes a bell press ask first", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Reminders from the old schedule");

		await fireEvent.press(bell("Crew-12"));

		await waitFor(() =>
			expect(Alert.alert).toHaveBeenCalledWith(
				"Is this one of your old reminders?",
				expect.any(String),
				expect.any(Array),
			),
		);
		expect(bell("Crew-12")).not.toBeChecked();
	});

	it("doesn't make a bell press ask once their times have passed", async () => {
		await AsyncStorage.setItem(
			"spacebits.launch-reminders",
			JSON.stringify([
				{
					id: 41,
					title: "Old Crew",
					anchor: { time: clock - 60_000, kind: "liftoff" },
					seenAt: clock,
				},
			]),
		);
		legacy = [];
		await renderRouter("./src/app", { initialUrl: "/launches" });
		await screen.findByText("Reminders from the old schedule");

		await fireEvent.press(bell("Crew-12"));

		await waitFor(() => expect(bell("Crew-12")).toBeChecked());
		expect(Alert.alert).not.toHaveBeenCalledWith(
			"Is this one of your old reminders?",
			expect.any(String),
			expect.any(Array),
		);
	});
});
