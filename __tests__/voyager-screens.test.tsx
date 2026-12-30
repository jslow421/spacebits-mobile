/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { NotificationResponse } from "expo-notifications";
import { router as appRouter } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Platform } from "react-native";

import { deepSpaceFeed } from "@/api/feeds";
import { restartIss } from "@/iss/store";
import { restartReminders } from "@/reminders/store";
import { getPingState, restartPing } from "@/voyager/store";

import { jsonResponse, makeDeepSpace, schedule } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const key = "spacebits.voyager-ping";
const hour = 60 * 60_000;
const day = 24 * hour;
/** 06:00 in Chicago on December 25. */
const morning = Date.parse("2026-12-25T12:00:00Z");
let clock = morning;
let deepSpace: unknown;

const respond = () => {
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
		if (!String(url).endsWith("/deep-space")) {
			return jsonResponse({ ...schedule([]), people: [], data: { near_earth_objects: [] } });
		}
		return deepSpace instanceof Error ? Promise.reject(deepSpace) : jsonResponse(deepSpace);
	});
};

/** A ping sent `ago` before now, which takes a day to arrive. */
const save = (ago: number) =>
	AsyncStorage.setItem(key, JSON.stringify({ sentAt: clock - ago, arrivesAt: clock - ago + day }));

const open = () => renderRouter("./src/app", { initialUrl: "/tonight/voyager" });
const sendButton = () => screen.queryByRole("button", { name: "Send ping" });

beforeEach(async () => {
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	deepSpace = makeDeepSpace();
	respond();
	// The feed is shared between tests. Loading it long ago makes each test's first look load it again.
	clock = morning - 30 * day;
	await deepSpaceFeed.refresh();
	clock = morning;
	restartPing();
	restartIss();
	restartReminders();
	await AsyncStorage.clear();
	system.reset();
});

afterEach(() => jest.restoreAllMocks());

describe("before sending", () => {
	it("gives the distance, signal time, date and source, and says nothing is transmitted", async () => {
		await open();

		expect(await screen.findByText("173.51 AU")).toBeOnTheScreen();
		expect(screen.getByText("25,956,732,711 km")).toBeOnTheScreen();
		expect(screen.getByText("24 hours 3 minutes")).toBeOnTheScreen();
		expect(screen.getByText(/^Estimate for Dec 25, 00:00 UTC from/)).toBeOnTheScreen();
		expect(screen.getByRole("link", { name: "NASA/JPL Horizons" })).toBeOnTheScreen();
		expect(screen.getByText(/^This is a simulation\. Nothing is transmitted to Voyager 1/)).toBeOnTheScreen();
		expect(sendButton()).toBeOnTheScreen();
	});

	it("says when the estimate is out of date, and still sends", async () => {
		deepSpace = makeDeepSpace({ asOfUtc: "2026-12-23T00:00:00Z" });

		await open();

		expect(await screen.findByText(/^This estimate is out of date/)).toBeOnTheScreen();
		expect(sendButton()).toBeOnTheScreen();
	});

	it("hides an estimate over seven days old, and can check again", async () => {
		deepSpace = makeDeepSpace({ asOfUtc: "2026-12-17T00:00:00Z" });
		await open();

		expect(await screen.findByText(/^The last estimate, for Dec 17, 00:00 UTC, is more than/)).toBeOnTheScreen();
		expect(screen.queryByText(/AU$/)).not.toBeOnTheScreen();
		expect(sendButton()).not.toBeOnTheScreen();

		deepSpace = makeDeepSpace();
		await fireEvent.press(screen.getByRole("button", { name: "Check again" }));

		expect(await screen.findByText("173.51 AU")).toBeOnTheScreen();
	});

	it("can’t send without an estimate", async () => {
		deepSpace = makeDeepSpace(null);

		await open();

		expect(await screen.findByText(/^There’s no distance estimate for Voyager 1/)).toBeOnTheScreen();
		expect(sendButton()).not.toBeOnTheScreen();
	});

	it("can’t send while the saved ping can’t be read", async () => {
		const read = jest.mocked(AsyncStorage.getItem);
		const working = read.getMockImplementation()!;
		read.mockImplementation(async (name) => {
			if (name === key) throw new Error("locked");
			return null;
		});

		await open();

		expect(await screen.findByText(/^Couldn’t read your saved ping/)).toBeOnTheScreen();
		expect(await screen.findByText("173.51 AU")).toBeOnTheScreen();
		expect(sendButton()).not.toBeOnTheScreen();
		read.mockImplementation(working);
	});
});

describe("a ping in flight", () => {
	it("is timed from the signal time at sending", async () => {
		await open();

		await fireEvent.press(await screen.findByRole("button", { name: "Send ping" }));

		expect(await screen.findByText("Your ping is on its way")).toBeOnTheScreen();
		expect(screen.getByRole("timer", { name: "Arrives in 1 days, 0 hours and 3 minutes" })).toBeOnTheScreen();
		expect(screen.getByText("Fri, Dec 25, 6:00 AM CST")).toBeOnTheScreen();
		expect(screen.getByText("Sat, Dec 26, 6:03 AM CST")).toBeOnTheScreen();
		expect(await screen.findByText("An alert is set for when it arrives.")).toBeOnTheScreen();
		expect(sendButton()).not.toBeOnTheScreen();
		expect(system.held.size).toBe(1);
	});

	it("says no alert will come when permission is refused", async () => {
		system.refuse();
		await open();

		await fireEvent.press(await screen.findByRole("button", { name: "Send ping" }));

		expect(await screen.findByText(/^Notifications are turned off for SpaceBits, so no alert/)).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Open Settings" })).toBeOnTheScreen();
		expect(screen.getByText("Your ping is on its way")).toBeOnTheScreen();
	});

	it("says on screen when the ping couldn’t be saved, as browsers show no pop-up", async () => {
		jest.replaceProperty(Platform, "OS", "web");
		await open();
		const send = await screen.findByRole("button", { name: "Send ping" });
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("full"));

		await fireEvent.press(send);

		expect(await screen.findByText(/^Couldn’t save your ping/)).toBeOnTheScreen();
		expect(screen.getByText("Your ping is on its way")).toBeOnTheScreen();
	});

	it("offers a retry when the alert can’t be checked", async () => {
		system.grant();
		await save(hour);
		notifications.getAllScheduledNotificationsAsync.mockRejectedValue(new Error("unavailable"));

		await open();

		expect(await screen.findByText(/^Couldn’t set the alert/)).toBeOnTheScreen();
		expect(screen.queryByText("Setting the alert…")).not.toBeOnTheScreen();
		notifications.getAllScheduledNotificationsAsync.mockImplementation(async () => [...system.held.values()]);
	});

	it("says when its Android channel is off", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.grant();
		system.channelOff = true;
		await save(hour);

		await open();

		expect(await screen.findByText(/^“Voyager ping” notifications are turned off/)).toBeOnTheScreen();
	});

	it("offers exact timing, without which the alert may be late", async () => {
		jest.replaceProperty(Platform, "OS", "android");
		system.grant();
		system.exact = false;
		await save(hour);
		await open();

		await fireEvent.press(await screen.findByRole("button", { name: "Allow exact timing" }));

		await waitFor(() => expect(screen.queryByText(/^The alert may come late/)).not.toBeOnTheScreen());
		expect(getPingState()).toMatchObject({ exact: true, held: true });
	});

	it("says in a browser that no alert will come, before and after sending", async () => {
		jest.replaceProperty(Platform, "OS", "web");
		await open();

		expect(await screen.findByText(/^No alert will come in a browser/)).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Send ping" }));

		expect(await screen.findByText(/^A browser can’t set notifications, so no alert/)).toBeOnTheScreen();
		expect(system.held.size).toBe(0);
	});

	it("is still shown when the estimate can’t be loaded", async () => {
		system.grant();
		await save(hour);
		deepSpace = new Error("offline");

		await open();

		expect(await screen.findByText("Your ping is on its way")).toBeOnTheScreen();
		expect(await screen.findByText(/distance estimate is unavailable|Couldn’t refresh/)).toBeOnTheScreen();
	});
});

it("lets a ping be sent when the saved one was sent with the clock set ahead", async () => {
	system.grant();
	await save(-day);

	await open();

	await fireEvent.press(await screen.findByRole("button", { name: "Send ping" }));
	expect(await screen.findByText("Your ping is on its way")).toBeOnTheScreen();
	expect(screen.getByText("Fri, Dec 25, 6:00 AM CST")).toBeOnTheScreen();
});

it("shows that a ping has arrived, and lets another be sent", async () => {
	system.grant();
	await save(day + hour);

	await open();

	expect(await screen.findByText("Your ping has arrived")).toBeOnTheScreen();
	expect(screen.queryByRole("timer")).not.toBeOnTheScreen();
	await fireEvent.press(await screen.findByRole("button", { name: "Send ping" }));
	expect(await screen.findByText("Your ping is on its way")).toBeOnTheScreen();
});

describe("on the Tonight tab", () => {
	it("leads to the ping", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/tonight" });

		await fireEvent.press(await screen.findByRole("link", { name: "Open Voyager 1" }));

		expect(router.getPathname()).toBe("/tonight/voyager");
	});

	it("says when a ping arrives", async () => {
		system.grant();
		await save(hour);

		await renderRouter("./src/app", { initialUrl: "/tonight" });

		expect(await screen.findByText("Your ping arrives Sat, Dec 26, 5:00 AM CST.")).toBeOnTheScreen();
	});
});

describe("tapping the alert", () => {
	// Each test has its own date, because a tap that was already acted on is ignored.
	const tap = (date: number) =>
		({
			actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
			notification: { date, request: { identifier: "voyager-ping:1", content: { data: {} } } },
		}) as unknown as NotificationResponse;

	it("opens the ping while the app is running", async () => {
		const router = await renderRouter("./src/app", { initialUrl: "/people" });
		await waitFor(() => expect(system.listeners.size).toBe(1));

		await act(() => system.listeners.forEach((listener) => listener(tap(1))));

		expect(router.getPathname()).toBe("/tonight/voyager");
		// The home screen is underneath, so there's a way back to it.
		await act(() => appRouter.back());
		expect(router.getPathname()).toBe("/tonight");
	});

	it("opens the ping from a cold start", async () => {
		system.lastResponse = tap(2);
		system.grant();
		await save(day + hour);

		const router = await renderRouter("./src/app", { initialUrl: "/" });

		await waitFor(() => expect(router.getPathname()).toBe("/tonight/voyager"));
		expect(await screen.findByText("Your ping has arrived")).toBeOnTheScreen();
		expect(system.lastResponse).toBeNull();
	});
});
