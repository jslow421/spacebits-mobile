import AsyncStorage from "@react-native-async-storage/async-storage";
import { isRunningInExpoGo, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { launchesFeed } from "@/api/feeds";
import { isScheduleOutdated } from "@/lib/launches";
import { widgetProps, widgetTimeline } from "@/lib/widget";

/** Versioned, so that the first run after an upgrade is due to replace what the older version wrote. */
const storageKey = "spacebits.next-launch-widget.v2";
/** How old the widget's schedule gets before the background task fetches for the widget's sake alone. */
const refreshAfter = 60 * 60_000;

/** False in Expo Go, on the web and under Jest, which don't have the native module. */
export const widgetSupported = () => !isRunningInExpoGo() && requireOptionalNativeModule("ExpoWidgets") !== null;

/**
 * Importing the layout registers it, which stores it without redrawing anything. The import throws without the
 * native module, so it's only done when asked for.
 */
function loadWidget() {
	if (!widgetSupported()) return undefined;
	try {
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		return (require("./next-launch") as typeof import("./next-launch")).default;
	} catch (error) {
		if (__DEV__) console.warn(error);
		return undefined;
	}
}

/** Writes the schedule just loaded to the widget. Resolves to false if that failed. */
export async function updateWidget(): Promise<boolean> {
	const widget = loadWidget();
	const { data, loadedAt, failed } = launchesFeed.getState();
	if (!widget || !data || !loadedAt || failed) return true;
	// An out of date schedule doesn't replace what the widget has. It isn't recorded as a write either, so the
	// background task stays due to fetch a newer one.
	if (isScheduleOutdated(data.updated_at, Date.now())) return true;
	try {
		const { launches, updated_at } = data;
		// Only iOS can be told in advance what to show later.
		if (Platform.OS === "ios") widget.updateTimeline(widgetTimeline(launches, updated_at, Date.now()));
		else widget.updateSnapshot(widgetProps(launches, updated_at, Date.now(), { isStamped: true }));
		await AsyncStorage.setItem(storageKey, String(loadedAt));
		return true;
	} catch (error) {
		if (__DEV__) console.warn(error);
		return false;
	}
}

/**
 * Whether the background task should fetch the schedule for the widget. Nothing says whether one has been
 * placed, so this only asks how long ago it was last written.
 */
export async function isWidgetDue(): Promise<boolean> {
	if (!widgetSupported()) return false;
	const written = Number(await AsyncStorage.getItem(storageKey));
	return Date.now() - written >= refreshAfter;
}

/** A new version of the app may have changed the layout, which shouldn't wait for data to show. */
function redraw() {
	try {
		loadWidget()?.reload();
	} catch (error) {
		if (__DEV__) console.warn(error);
	}
}

/** Writes the widget after each successful load of the launch feed. */
export function watchWidgetFeed(): () => void {
	redraw();
	let written: number | undefined;
	function check() {
		const { loadedAt, failed } = launchesFeed.getState();
		if (!loadedAt || failed || loadedAt === written) return;
		written = loadedAt;
		void updateWidget();
	}
	const unsubscribe = launchesFeed.subscribe(check);
	check();
	return unsubscribe;
}
