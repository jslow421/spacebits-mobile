import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { launchesFeed } from "@/api/feeds";

import { remindersSupported } from "./notifications";
import { getReminderState, loadReminders, syncReminders } from "./store";

export const backgroundTaskName = "spacebits.launch-reminders";

/** Picks up schedule changes while the app is closed. */
export async function refreshInBackground(): Promise<BackgroundTask.BackgroundTaskResult> {
	const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
	try {
		await loadReminders();
		if (!getReminderState().followed.length) return Success;
		await launchesFeed.refresh();
		if (launchesFeed.getState().failed) return Failed;
		return (await syncReminders()) ? Success : Failed;
	} catch (error) {
		if (__DEV__) console.warn(error);
		return Failed;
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
