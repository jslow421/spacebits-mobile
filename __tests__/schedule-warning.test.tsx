import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Alert, Platform } from "react-native";

import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { followLaunch, restartReminders, syncReminders } from "@/reminders/store";
import { toggleReminder } from "@/reminders/toggle";

import { jsonResponse, makeLaunch } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const hour = 60 * 60_000;
const launches = [
	makeLaunch({ id: 1, name: "Crew-12", t0: "2099-01-05T12:00Z" }),
	makeLaunch({ id: 2, name: "Transporter-20", date_str: "Q1 2099" }),
];
const warning = /Launch times may have changed\.$/;

/** Serves a schedule collected `age` before the moment it's asked for, or one that doesn't say when. */
const respondWith = (age?: number, result: Launch[] = launches) => {
	globalThis.fetch = jest.fn(async () =>
		jsonResponse({
			collected_at: age === undefined ? undefined : new Date(Date.now() - age).toISOString(),
			launches: { result },
		}),
	);
};

const goOffline = () => {
	globalThis.fetch = jest.fn(async () => {
		throw new Error("offline");
	});
};

/** As if the app had been left for this long. renderRouter uses fake timers, so the clock can be set. */
const wait = (time: number) =>
	act(async () => {
		jest.setSystemTime(Date.now() + time);
		await jest.advanceTimersByTimeAsync(1000);
	});

// The feed is shared between tests, so move past its stale time to make each one load afresh.
let clock = Date.now();

beforeEach(async () => {
	restartReminders();
	await AsyncStorage.clear();
	notifications.system.reset();
	clock += 24 * hour;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe.each([
	["launches screen", "/launches"],
	["launch screen", "/launches/1"],
	["screen of a launch that isn't listed", "/launches/999"],
])("the %s", (_, url) => {
	const open = async () => {
		await renderRouter("./src/app", { initialUrl: url });
		await act(async () => {});
	};

	it("says how old an out of date schedule is", async () => {
		respondWith(3 * hour);

		await open();

		expect(screen.getByText("Last updated 3 hours ago. Launch times may have changed.")).toBeOnTheScreen();
	});

	it.each([
		["is recent", hour],
		["doesn't say when it was collected", undefined],
	])("says nothing when the schedule %s", async (__, age) => {
		respondWith(age);

		await open();

		expect(screen.queryByText(warning)).not.toBeOnTheScreen();
	});

	it("starts warning as a copy kept offline ages", async () => {
		respondWith(0);
		await open();
		expect(screen.queryByText(warning)).not.toBeOnTheScreen();

		goOffline();
		await wait(2 * hour + 60_000);

		expect(screen.getByText("Last updated 2 hours ago. Launch times may have changed.")).toBeOnTheScreen();
	});
});

it("keeps the launches listed, and drops the warning once a fresh schedule arrives", async () => {
	respondWith(50 * hour);
	await renderRouter("./src/app", { initialUrl: "/launches" });
	expect(await screen.findByText("Last updated 2 days ago. Launch times may have changed.")).toBeOnTheScreen();
	expect(screen.getByText("Crew-12")).toBeOnTheScreen();
	expect(screen.getByText("Transporter-20")).toBeOnTheScreen();

	respondWith(0);
	await act(() => launchesFeed.refresh());

	expect(screen.queryByText(warning)).not.toBeOnTheScreen();
});

/** Turns a launch's bell on beforehand, with notifications allowed. */
async function follow(launch: Launch) {
	notifications.system.grant();
	await followLaunch(launch, Date.now());
	await syncReminders();
}

/** Loads a schedule collected `age` ago, then opens a launch's screen. */
async function openLaunch(id: number, age: number, result: Launch[]) {
	respondWith(age, result);
	await launchesFeed.refresh();
	await syncReminders();
	await renderRouter("./src/app", { initialUrl: `/launches/${id}` });
	await act(async () => {});
}

it("warns on the screen of a followed launch that isn't listed", async () => {
	await follow(makeLaunch({ id: 999, name: "Europa Clipper", t0: "2099-03-01T12:00Z" }));

	await openLaunch(999, 3 * hour, launches);

	expect(screen.getByText(/^This launch isn’t in the current schedule/)).toBeOnTheScreen();
	expect(screen.getByText("Last updated 3 hours ago. Launch times may have changed.")).toBeOnTheScreen();
});

describe("the reminder card while the schedule is out of date", () => {
	const later = { ...launches[0], t0: "2099-01-07T12:00Z" };
	const promise = "If the time changes, alerts move once the app has refreshed.";
	const waiting = /alerts won’t change until a newer one arrives\./;
	const offAndOn = /Turning the bell off and on uses the launch time now on this screen\.$/;
	const alertDays = () =>
		[...notifications.system.held.values()].map((request) =>
			new Date((request.trigger as { date: number }).date).toISOString().slice(0, 10),
		);
	const bell = () => screen.getByRole("switch", { name: "Reminders for Crew-12" });

	it("doesn't promise that a refresh will move alerts, and turning the bell off and on does", async () => {
		await follow(launches[0]);

		await openLaunch(1, 3 * hour, [later]);

		expect(screen.getByText(waiting)).toHaveTextContent(offAndOn);
		expect(screen.queryByText(promise)).not.toBeOnTheScreen();
		expect(alertDays().sort()).toEqual(["2099-01-04", "2099-01-05", "2099-01-05"]);

		await fireEvent.press(bell());
		await waitFor(() => expect(bell()).not.toBeChecked());
		await fireEvent.press(bell());
		await waitFor(() => expect(bell()).toBeChecked());
		await act(() => syncReminders());

		expect(alertDays().sort()).toEqual(["2099-01-06", "2099-01-07", "2099-01-07"]);
	});

	it("says alerts move on a refresh while the schedule is fresh", async () => {
		await follow(launches[0]);

		await openLaunch(1, 0, [launches[0]]);

		expect(screen.getByText(promise)).toBeOnTheScreen();
		expect(screen.queryByText(waiting)).not.toBeOnTheScreen();
	});

	it("says the same of a launch followed before it had a time", async () => {
		await follow({ ...launches[0], t0: null });

		await openLaunch(1, 3 * hour, [later]);

		expect(screen.getByText(waiting)).toHaveTextContent(offAndOn);
		expect(screen.queryByText(/^Alerts will be set once a time is announced/)).not.toBeOnTheScreen();
	});

	it("says the same of a launch that had moved off the schedule", async () => {
		await follow(launches[0]);
		// A schedule that reaches past its time without it, which turns its alerts off.
		respondWith(0, [makeLaunch({ id: 3, sort_date: String(Date.parse("2099-02-01T00:00Z") / 1000) })]);
		await launchesFeed.refresh();
		await syncReminders();

		await openLaunch(1, 3 * hour, [later]);

		expect(screen.getByText(waiting)).toHaveTextContent(offAndOn);
		expect(screen.queryByText(/They’re set again if it’s listed/)).not.toBeOnTheScreen();
	});

	it("doesn't suggest the bell once the time shown has passed", async () => {
		await follow(launches[0]);

		await openLaunch(1, 3 * hour, [{ ...launches[0], t0: "2020-01-05T12:00Z" }]);

		expect(screen.getByText(waiting)).not.toHaveTextContent(offAndOn);
	});
});

// The offer of exact timing is made once in a run of the app, so this is the only place in the file to meet it.
it("says in one alert that alerts may be late and the schedule out of date", async () => {
	jest.replaceProperty(Platform, "OS", "android");
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	notifications.system.grant();
	notifications.system.exact = false;
	respondWith(3 * hour);
	await launchesFeed.refresh();

	await toggleReminder(launches[0]);
	await syncReminders();

	expect(notifications.system.held.size).toBe(3);
	expect(alert).toHaveBeenCalledTimes(1);
	expect(alert).toHaveBeenCalledWith(
		"Alerts may arrive late",
		expect.stringMatching(/may arrive after their time[^]*last known time/),
		expect.any(Array),
	);
});
