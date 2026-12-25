import { Alert, Linking } from "react-native";

import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { syncPassAlerts } from "@/iss/store";
import { syncPing } from "@/voyager/store";

import { askForPermission, hasExactTiming, isChannelOff, requestExactTiming } from "./notifications";
import {
	followLaunch,
	getReminderState,
	loadReminders,
	recoverReminders,
	syncReminders,
	unfollowLaunch,
	UnreadableReminders,
} from "./store";

const busy = new Set<number>();
let offeredExactTiming = false;

export function openSettings() {
	void Linking.openSettings();
}

export async function allowExactTiming() {
	try {
		await requestExactTiming();
	} catch (error) {
		if (__DEV__) console.warn(error);
		Alert.alert("Couldn’t open the setting", "Look for “Alarms & reminders” in the settings for SpaceBits.");
	}
	await Promise.all([syncReminders(), syncPassAlerts(), syncPing()]);
}

export function explainBlocked(title: string, message: string) {
	Alert.alert(title, message, [
		{ text: "Not now", style: "cancel" },
		{ text: "Open Settings", onPress: openSettings },
	]);
}

export function explainUnsaved() {
	Alert.alert("Couldn’t save that change", "It applies for now, but may be undone when the app restarts.");
}

function explainFailure(error: unknown) {
	if (__DEV__) console.warn(error);
	Alert.alert("Couldn’t change the reminder", "Please try again.");
}

export async function turnOffReminder(id: number) {
	try {
		if (!(await unfollowLaunch(id))) explainUnsaved();
	} catch (error) {
		explainFailure(error);
	}
}

/** Loads the followed launches, replacing a saved list that can't be read. Says whether it had to. */
async function loadOrRecover(): Promise<boolean> {
	try {
		await loadReminders();
		return false;
	} catch (error) {
		if (!(error instanceof UnreadableReminders)) throw error;
		await recoverReminders(error);
		Alert.alert("Saved reminders couldn’t be read", "Please check which launch bells are on.");
		return true;
	}
}

function explainLateAlerts() {
	offeredExactTiming = true;
	Alert.alert(
		"Alerts may arrive late",
		"Android isn’t letting SpaceBits set exact alarms. Your reminder is on, but alerts may arrive after their time.",
		[
			{ text: "Not now", style: "cancel" },
			{ text: "Allow exact timing", onPress: () => void allowExactTiming() },
		],
	);
}

/** Turns a launch's bell on or off, asking for permission the first time one is turned on. */
export async function toggleReminder(launch: Launch) {
	// A second press while the permission prompt is up would start another one.
	if (busy.has(launch.id)) return;
	busy.add(launch.id);
	try {
		// Every bell shows as off while the list can't be read, so a press then means "on".
		const recovered = await loadOrRecover();
		if (!recovered && getReminderState().followed.some(({ id }) => id === launch.id)) {
			await turnOffReminder(launch.id);
			return;
		}
		const seenAt = launchesFeed.getState().loadedAt ?? Date.now();
		if (!(await askForPermission())) {
			explainBlocked(
				"Notifications are off",
				"Allow notifications for SpaceBits in Settings to get launch reminders.",
			);
			return;
		}
		if (await isChannelOff()) {
			explainBlocked(
				"Launch reminders are off",
				"Turn on “Launch reminders” in the notification settings for SpaceBits to get alerts.",
			);
			return;
		}
		if (!(await followLaunch(launch, seenAt))) explainUnsaved();
		if (!offeredExactTiming && !(await hasExactTiming())) explainLateAlerts();
	} catch (error) {
		explainFailure(error);
	} finally {
		busy.delete(launch.id);
	}
}
