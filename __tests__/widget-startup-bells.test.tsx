// In its own file so that the app starts with nothing loaded, as it does on a phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import { act, renderRouter, waitFor } from "expo-router/testing-library";

import { backgroundTaskName } from "@/reminders/background";
import { getReminderState } from "@/reminders/store";

import { registered } from "./helpers/background-mock";
import { jsonResponse, schedule, uuid } from "./helpers/fixtures";

jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	isRunningInExpoGo: () => false,
	requireOptionalNativeModule: (name: string) =>
		name === "ExpoWidgets" ? {} : jest.requireActual("expo").requireOptionalNativeModule(name),
}));
const mockWidget = { updateTimeline: jest.fn(), updateSnapshot: jest.fn(), reload: jest.fn() };
jest.mock("@/widget/next-launch", () => ({ __esModule: true, default: mockWidget }));

it("doesn't slow the task down while the saved bells are still being read", async () => {
	registered.set(backgroundTaskName, { minimumInterval: 15 });
	const saved = JSON.stringify([{ id: uuid(1), title: "Crew-12", seenAt: Date.now() }]);
	let release = () => {};
	const held = new Promise<string>((resolve) => (release = () => resolve(saved)));
	const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
	jest.mocked(AsyncStorage.getItem).mockImplementation((key) =>
		key === "spacebits.launch-reminders.v2" ? held : read(key),
	);
	globalThis.fetch = jest.fn(async () => jsonResponse({ ...schedule([]), people: [] }));
	jest.spyOn(console, "warn").mockImplementation(() => {});

	const app = await renderRouter("./src/app", { initialUrl: "/launches" });
	await act(async () => {});
	expect(getReminderState().isLoaded).toBe(false);

	await act(async () => release());
	await waitFor(() => expect(getReminderState().followed).toHaveLength(1));
	await act(async () => {});

	expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
	expect(registered.get(backgroundTaskName)).toEqual({ minimumInterval: 15 });
	await app.unmount();
});
