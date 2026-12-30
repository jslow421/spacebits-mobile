// In its own file so that the app starts with nothing loaded, as it does on a phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import { act, renderRouter, waitFor } from "expo-router/testing-library";
import { AppState, type AppStateStatus } from "react-native";

import { backgroundTaskName, refreshInBackground } from "@/reminders/background";
import { followLaunch, getReminderState } from "@/reminders/store";

import { registered } from "./helpers/background-mock";
import { confirmed, jsonResponse, makeLaunch, schedule, uuid } from "./helpers/fixtures";

jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	isRunningInExpoGo: () => false,
	requireOptionalNativeModule: (name: string) =>
		name === "ExpoWidgets" ? {} : jest.requireActual("expo").requireOptionalNativeModule(name),
}));
const mockWidget = { updateTimeline: jest.fn(), updateSnapshot: jest.fn(), reload: jest.fn() };
jest.mock("@/widget/next-launch", () => ({ __esModule: true, default: mockWidget }));

it("leaves the task as it is while the app is away, except to turn it up", async () => {
	jest.spyOn(console, "warn").mockImplementation(() => {});
	const listeners = new Set<(status: AppStateStatus) => void>();
	jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
		listeners.add(listener);
		return { remove: () => listeners.delete(listener) } as never;
	});
	Object.defineProperty(AppState, "currentState", { value: "background", configurable: true });
	const change = (status: AppStateStatus) => act(() => listeners.forEach((listener) => listener(status)));

	const launch = makeLaunch({ id: uuid(1), ...confirmed("2099-01-01T12:00:00Z") });
	const later = makeLaunch({ id: uuid(2), ...confirmed("2099-06-01T12:00:00Z") });
	registered.set(backgroundTaskName, { minimumInterval: 15 });
	await AsyncStorage.setItem(
		"spacebits.launch-reminders.v2",
		JSON.stringify([{ id: uuid(1), title: "Crew-12", seenAt: Date.now() }]),
	);
	// Stamped when asked, as the test moves the clock.
	globalThis.fetch = jest.fn(async () => jsonResponse({ ...schedule([launch, later]), people: [] }));

	const app = await renderRouter("./src/app", { initialUrl: "/launches" });
	await waitFor(() => expect(getReminderState().followed).toHaveLength(1));

	// The task's own run drops the last bell, once its launch is long past.
	jest.setSystemTime(Date.parse("2099-02-15T00:00Z"));
	await act(async () => {
		await refreshInBackground();
	});
	expect(getReminderState().followed).toHaveLength(0);
	expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
	expect(registered.get(backgroundTaskName)).toEqual({ minimumInterval: 15 });

	await change("active");
	await waitFor(() => expect(registered.get(backgroundTaskName)).toEqual({ minimumInterval: 60 }));

	await change("background");
	await act(async () => {
		await followLaunch(later, Date.now());
	});
	await waitFor(() => expect(registered.get(backgroundTaskName)).toEqual({ minimumInterval: 15 }));
	await app.unmount();
});
