import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { issFeed, launchesFeed } from "@/api/feeds";
import { getIssState, loadIss, refetchAfter, syncPassAlerts, updateForecast } from "@/iss/store";
import { getPingState, loadPing, syncPing } from "@/voyager/store";

import { remindersSupported } from "./notifications";
import { getReminderState, loadReminders, syncReminders } from "./store";

export const backgroundTaskName = "spacebits.launch-reminders";

async function refreshLaunches(): Promise<boolean> {
	await loadReminders();
	if (!getReminderState().followed.length) return true;
	await launchesFeed.refresh();
	if (launchesFeed.getState().failed) return false;
	return syncReminders();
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

/** Once a ping has arrived there may be nothing to run for, and nobody opening the app to say so. */
async function stopAfterArrival(): Promise<boolean> {
	const { ping } = getPingState();
	const reminders = getReminderState();
	const passes = getIssState();
	const isIdle = reminders.isLoaded && !reminders.followed.length && passes.isLoaded && !passes.alertsOn;
	if (ping && ping.arrivesAt <= Date.now() && isIdle) await setBackgroundRefresh(false);
	return true;
}

/** Picks up schedule and trajectory changes while the app is closed. */
export async function refreshInBackground(): Promise<BackgroundTask.BackgroundTaskResult> {
	const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
	// Side by side, so that a failure or a slow server on one side doesn't hold up the other.
	const results = await Promise.all([attempt(refreshLaunches), attempt(refreshPasses), attempt(refreshPing)]);
	await attempt(stopAfterArrival);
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

export async function setBackgroundRefresh(isWanted: boolean) {
	if (!remindersSupported()) return;
	try {
		// The interval is only a minimum, and 15 minutes is the shortest allowed.
		if (isWanted) await BackgroundTask.registerTaskAsync(backgroundTaskName, { minimumInterval: 15 });
		else await BackgroundTask.unregisterTaskAsync(backgroundTaskName);
	} catch (error) {
		if (__DEV__) console.warn(error);
	}
}
