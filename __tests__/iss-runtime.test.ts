// In its own file, with a server that only fails, so that nothing but resume() has anything to act on.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { issFeed } from "@/api/feeds";
import { usePassSync } from "@/iss/runtime";
import { getIssState, restartIss } from "@/iss/store";
import { timeSegments } from "@/lib/iss/feed";
import { searchPasses, type VisiblePass } from "@/lib/iss/passes";

import { jsonResponse } from "./helpers/fixtures";
import { chicago, end, feed, start } from "./helpers/iss";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const hour = 60 * 60_000;
const now = start + hour;

let passes: VisiblePass[];
const listeners = new Set<(status: AppStateStatus) => void>();
const comeBack = () => act(async () => listeners.forEach((listener) => listener("active")));
const downloads = () => jest.mocked(fetch).mock.calls.length;

const save = ({ alertsOn, loadedAt }: { alertsOn: boolean; loadedAt?: number }) =>
	AsyncStorage.setItem(
		"spacebits.iss-passes",
		JSON.stringify({
			place: chicago,
			alertsOn,
			forecast: loadedAt !== undefined && {
				place: chicago,
				passes,
				trajectory: { generatedAt: start, validFrom: start, validUntil: end },
				loadedAt,
			},
		}),
	);

async function startApp() {
	await renderHook(() => usePassSync());
	await waitFor(() => expect(getIssState().isLoaded).toBe(true));
	await act(async () => {});
}

beforeAll(async () => {
	passes = await searchPasses(timeSegments(feed), chicago, start);
});

beforeEach(async () => {
	jest.spyOn(Date, "now").mockReturnValue(now);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "log").mockImplementation(() => {});
	listeners.clear();
	jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
		listeners.add(listener);
		return { remove: () => listeners.delete(listener) } as never;
	});
	globalThis.fetch = jest.fn(async () => jsonResponse({}, 503));
	restartIss();
	await AsyncStorage.clear();
	system.reset();
	system.grant();
});

afterEach(() => jest.restoreAllMocks());

it("sets the alerts on starting, and again on coming back", async () => {
	await save({ alertsOn: true, loadedAt: now - hour });

	await startApp();
	await waitFor(() => expect(system.held.size).toBe(2));

	system.held.clear();
	await comeBack();
	await waitFor(() => expect(system.held.size).toBe(2));
});

it("works out passes that are missing for a trajectory already loaded", async () => {
	// A refresh that failed leaves what was loaded before, which the feed watcher passes over.
	jest.spyOn(issFeed, "getState").mockReturnValue({ data: feed, loadedAt: now, isLoading: false, failed: true });
	await save({ alertsOn: false });

	await startApp();

	await waitFor(() => expect(getIssState().forecast?.passes).toHaveLength(2), { timeout: 5_000 });
});

it.each([
	["the alerts are off", { alertsOn: false, loadedAt: now - 7 * hour }],
	["the last download is recent", { alertsOn: true, loadedAt: now - 5 * hour }],
])("downloads nothing while %s", async (_, saved) => {
	await save(saved);

	await startApp();
	await comeBack();

	expect(downloads()).toBe(0);
});

it.each([
	["old", { alertsOn: true, loadedAt: now - 7 * hour }],
	["missing", { alertsOn: true }],
])("downloads the trajectory for the alerts when the passes are %s", async (_, saved) => {
	await save(saved);

	await startApp();

	await waitFor(() => expect(downloads()).toBe(1));
	expect(String(jest.mocked(fetch).mock.calls[0][0])).toMatch(/\/iss$/);
});
