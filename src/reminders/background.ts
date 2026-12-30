import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { issFeed, launchesFeed, legacyLaunchesFeed } from "@/api/feeds";
import { getIssState, loadIss, refetchAfter, syncPassAlerts, updateForecast } from "@/iss/store";
import { getPingState, loadPing, syncPing } from "@/voyager/store";
import { isWidgetDue, updateWidget } from "@/widget/update";

import { remindersSupported } from "./notifications";
import { getReminderState, loadReminders, syncReminders } from "./store";

export const backgroundTaskName = "spacebits.launch-reminders";
// The fewest minutes between runs: for alerts, the shortest allowed, and for a widget alone, fewer wake-ups.
export const alertsInterval = 15;
export const widgetInterval = 60;

async function refreshLaunches(): Promise<boolean> {
	// Bells that can't be read make this a failure, but are no reason to leave the widget behind.
	const isRead = await attempt(() => loadReminders().then(() => true));
	const { followed, legacy } = getReminderState();
	const isFollowing = followed.length > 0 || legacy.length > 0;
	const needsSchedule = followed.length > 0 || (await isWidgetDue());
	if (!isFollowing && !needsSchedule) return isRead;
	// The old schedule is only for reminders saved from it, and only while any are left.
	const needsLegacy = legacy.length > 0;
	await Promise.all([needsSchedule && launchesFeed.refresh(), needsLegacy && legacyLaunchesFeed.refresh()]);
	// Alerts before the widget, in case the system cuts the task short. A failed load changes no times, but it
	// still counts against an old schedule that can't be read.
	const synced = !isFollowing || (await syncReminders());
	const written = !needsSchedule || (await updateWidget());
	// Once its alerts are paused, the old schedule failing is expected, and shouldn't count against the task.
	const isLegacyMissed =
		legacyLaunchesFeed.getState().failed && getReminderState().legacy.some(({ paused }) => !paused);
	const fetched = !(needsSchedule && launchesFeed.getState().failed) && !(needsLegacy && isLegacyMissed);
	return isRead && synced && written && fetched;
}

async function refreshPasses(): Promise<boolean> {
	await loadIss();
	const { alertsOn, place, forecast } = getIssState();
	if (!alertsOn || !place) return true;
	let fetched = true;
	// The trajectory is large, so it is only downloaded again once the last one has aged.
	if (!forecast || Date.now() - forecast.loadedAt > refetchAfter) {
		await issFeed.refresh();
		fetched = !issFeed.getState().failed;
	}
	// The saved passes still get their alerts topped up when the download fails.
	const calculated = await updateForecast();
	const synced = await syncPassAlerts();
	return fetched && calculated && synced;
}

/** A ping never moves, so this only puts its alert back if the system lost it. */
async function refreshPing(): Promise<boolean> {
	await loadPing();
	return getPingState().ping ? syncPing() : true;
}

/**
 * Picks up schedule and trajectory changes while the app is closed. It leaves its own registration as it is,
 * even with nothing left to run for, since changing that loses the run. The app does so when next in use.
 */
export async function refreshInBackground(): Promise<BackgroundTask.BackgroundTaskResult> {
	const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
	// Side by side, so that a failure or a slow server on one side doesn't hold up the other.
	const results = await Promise.all([attempt(refreshLaunches), attempt(refreshPasses), attempt(refreshPing)]);
	return results.every(Boolean) ? Success : Failed;
}

async function attempt(refresh: () => Promise<boolean>): Promise<boolean> {
	try {
		return await refresh();
	} catch (error) {
		if (__DEV__) console.warn(error);
		return false;
	}
}

// The system can start the app just to run this, so it has to be defined as soon as the bundle loads.
TaskManager.defineTask(backgroundTaskName, refreshInBackground);

let registering: Promise<void> = Promise.resolve();

/**
 * Has the task run no more often than every `minutes`, or not at all if that's undefined. Changes are made one
 * at a time, in the order asked for.
 */
export function setBackgroundRefresh(minutes: number | undefined): Promise<void> {
	registering = registering.then(() => register(minutes));
	return registering;
}

async function register(minutes: number | undefined) {
	if (!remindersSupported()) return;
	try {
		if (minutes === undefined) {
			await BackgroundTask.unregisterTaskAsync(backgroundTaskName);
			return;
		}
		// Registering a task that already is does nothing, so a new interval takes starting over.
		if (await TaskManager.isTaskRegisteredAsync(backgroundTaskName)) {
			const options =
				await TaskManager.getTaskOptionsAsync<BackgroundTask.BackgroundTaskOptions>(backgroundTaskName);
			if (options?.minimumInterval === minutes) return;
			await BackgroundTask.unregisterTaskAsync(backgroundTaskName);
		}
		await BackgroundTask.registerTaskAsync(backgroundTaskName, { minimumInterval: minutes });
	} catch (error) {
		if (__DEV__) console.warn(error);
	}
}
