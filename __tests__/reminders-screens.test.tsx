import AsyncStorage from "@react-native-async-storage/async-storage";
import { router as appRouter } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Alert, Platform } from "react-native";

import { getReminderState, restartReminders } from "@/reminders/store";

import { jsonResponse, makeLaunch } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const launches = [
	makeLaunch({ id: 1, name: "Crew-12", t0: "2099-01-05T12:00Z" }),
	makeLaunch({ id: 2, name: "Transporter-20", win_open: "2099-02-01T12:00Z" }),
	makeLaunch({ id: 3, name: "Neutron", date_str: "Q3 2099" }),
];

const respondWith = (result: unknown[]) => {
	globalThis.fetch = jest.fn(async () => jsonResponse({ launches: { result } }));
};
const bell = (name: string) => screen.getByRole("switch", { name: `Reminders for ${name}` });
const tap = (launchId: number, date = 1) =>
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

	it("has none for a window that opened over a day ago", async () => {
		respondWith([makeLaunch({ id: 1, name: "Crew-12", win_open: "2020-01-01T00:00Z" })]);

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
		await renderRouter("./src/app", { initialUrl: `/launches/${id}` });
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

	it("counts to the window opening when there's no liftoff time", async () => {
		await open(2);

		await turnOn("Transporter-20");

		expect(await screen.findByText("Alerts set before the launch window opens:")).toBeOnTheScreen();
	});

	it("says alerts wait for a time", async () => {
		await open(3);

		await turnOn("Neutron");

		expect(await screen.findByText(/^Alerts will be set once a time is announced/)).toBeOnTheScreen();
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
			"spacebits.launch-reminders",
			JSON.stringify([
				{
					id: 9,
					title: "Europa",
					anchor: { time: Date.parse("2099-03-01T00:00Z"), kind: "liftoff" },
					seenAt: 0,
				},
			]),
		);
		system.grant();

		await renderRouter("./src/app", { initialUrl: "/launches/9" });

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
	const save = (...entries: object[]) => AsyncStorage.setItem("spacebits.launch-reminders", JSON.stringify(entries));
	const entry = (id: number, title: string, iso: string) => ({
		id,
		title,
		anchor: { time: Date.parse(iso), kind: "liftoff" },
		seenAt: Date.now(),
	});

	it("are listed with what will happen, and can be turned off", async () => {
		respondWith([
			...launches,
			makeLaunch({ id: 4, name: "Last", sort_date: String(Date.parse("2099-06-01T00:00Z") / 1000) }),
		]);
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
		expect(getReminderState().followed.map(({ id }) => id)).toContain(8);
	});

	it("says on the launch screen that a moved launch has no alerts", async () => {
		respondWith([makeLaunch({ id: 4, sort_date: String(Date.parse("2099-06-01T00:00Z") / 1000) })]);
		await save(entry(8, "Europa", "2099-03-01T00:00Z"));
		system.grant();

		await renderRouter("./src/app", { initialUrl: "/launches/8" });

		expect(await screen.findByText(/^This launch was moved or pulled/)).toBeOnTheScreen();
		expect(screen.queryByText(/before ·/)).not.toBeOnTheScreen();
		expect(system.held.size).toBe(0);
	});
});

describe("tapping an alert", () => {
	it("opens the launch while the app is running", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/people" });
		await waitFor(() => expect(system.listeners.size).toBe(1));

		await act(() => system.listeners.forEach((listener) => listener(tap(2))));

		expect(router.getPathname()).toBe("/launches/2");
		expect(notifications.clearLastNotificationResponse).toHaveBeenCalled();
		// The schedule is underneath, so there's a way back to it.
		await act(() => appRouter.back());
		expect(router.getPathname()).toBe("/launches");
	});

	it("opens the launch from a cold start, and only that once", async () => {
		system.lastResponse = tap(1, 2);

		const first = await renderRouter("./src/app", { initialUrl: "/" });
		await waitFor(() => expect(first.getPathname()).toBe("/launches/1"));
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
