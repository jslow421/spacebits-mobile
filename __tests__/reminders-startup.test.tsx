// In its own file so that the app starts with nothing loaded, as it does on a phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { getReminderState } from "@/reminders/store";

import { confirmed, jsonResponse, makeLaunch, schedule, uuid } from "./helpers/fixtures";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const day = 24 * 60 * 60_000;

afterEach(() => jest.restoreAllMocks());

it("keeps the bell of a launch that slipped until the schedule arrives", async () => {
	// The launch was saved for a time long gone by, and has since moved two weeks ahead.
	const saved = Date.now() - 60 * day;
	const moved = new Date(Date.now() + 14 * day);
	moved.setUTCSeconds(0, 0);
	await AsyncStorage.setItem(
		"spacebits.launch-reminders.v2",
		JSON.stringify([
			{ id: uuid(1), title: "Crew-12", anchor: { time: saved, kind: "liftoff" }, seenAt: saved - day },
		]),
	);
	system.reset();
	system.grant();
	let arrive = () => {};
	const response = new Promise<Response>((resolve) => {
		arrive = () =>
			resolve(jsonResponse(schedule([makeLaunch({ name: "Crew-12", ...confirmed(moved.toISOString()) })])));
	});
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		String(url).endsWith("/upcoming-launches") ? response : jsonResponse({ people: [] }),
	);
	jest.spyOn(console, "warn").mockImplementation(() => {});

	const app = await renderRouter("./src/app", { initialUrl: "/launches" });
	await waitFor(() => expect(notifications.getAllScheduledNotificationsAsync).toHaveBeenCalled());
	await act(async () => {});

	expect(getReminderState().followed).toHaveLength(1);
	expect(await AsyncStorage.getItem("spacebits.launch-reminders.v2")).toContain("Crew-12");

	await act(async () => arrive());
	expect(await screen.findByText("Next launch")).toBeOnTheScreen();

	await waitFor(() => expect(system.held.size).toBe(3));
	expect(getReminderState().followed[0].anchor?.time).toBe(moved.getTime());
	await app.unmount();
});
