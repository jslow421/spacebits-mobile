// In its own file so that the app starts with nothing loaded, as it does on a phone.
import * as BackgroundTask from "expo-background-task";
import { extractExpoPathFromURL } from "expo-router/build/fork/extractPathFromURL";
import { renderRouter, screen, waitFor } from "expo-router/testing-library";

import { widgetTimeline } from "@/lib/widget";
import { backgroundTaskName } from "@/reminders/background";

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

const launch = makeLaunch({ id: uuid(7), name: "Crew-12", ...confirmed("2099-01-05T12:00:00Z") });

it("keeps the widget written and current with no bells or alerts, and a tap on it opens the launch", async () => {
	globalThis.fetch = jest.fn(async () => jsonResponse({ ...schedule([launch]), people: [] }));
	jest.spyOn(console, "warn").mockImplementation(() => {});
	const [{ props }] = widgetTimeline([launch], new Date().toISOString(), Date.now());

	// The router's own reading of a link into the app. The test renderer only takes paths.
	const app = await renderRouter("./src/app", { initialUrl: `/${extractExpoPathFromURL([], props.url)}` });

	expect(await screen.findByText("Share launch")).toBeOnTheScreen();
	expect(app.getPathname()).toBe(`/launches/${uuid(7)}`);
	await waitFor(() => expect(mockWidget.updateTimeline).toHaveBeenCalled());
	// With only the widget to run it for, hourly is enough.
	await waitFor(() => expect(registered.get(backgroundTaskName)).toEqual({ minimumInterval: 60 }));
	expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledTimes(1);
	expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
	await app.unmount();
});
