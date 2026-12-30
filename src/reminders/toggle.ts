import { router } from "expo-router";
import { Alert, Linking } from "react-native";

import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { syncPassAlerts } from "@/iss/store";
import { isScheduleOutdated, launchTitle } from "@/lib/launches";
import { launchAnchor, type Followed, type ReminderId } from "@/lib/reminders";
import { syncPing } from "@/voyager/store";

import { askForPermission, hasExactTiming, isChannelOff, requestExactTiming } from "./notifications";
import {
	followLaunch,
	getReminderState,
	loadReminders,
	recoverReminders,
	replaceReminder,
	syncReminders,
	unfollowLaunch,
	UnreadableReminders,
} from "./store";

const busy = new Set<string>();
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

export async function turnOffReminder(id: ReminderId) {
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

const outdatedNote =
	"The launch schedule is out of date, so no alerts are set yet. They’ll be set once a newer one arrives.";

function explainOutdated() {
	Alert.alert("Schedule is out of date", `The launch is followed. ${outdatedNote}`);
}

/** Says both things at once when the schedule is out of date too, rather than one alert on top of another. */
function explainLateAlerts(isOutdated: boolean) {
	offeredExactTiming = true;
	const late =
		"Android isn’t letting SpaceBits set exact alarms. Your reminder is on, but alerts may arrive after their time.";
	Alert.alert("Alerts may arrive late", isOutdated ? `${late}\n\n${outdatedNote}` : late, [
		{ text: "Not now", style: "cancel" },
		{ text: "Allow exact timing", onPress: () => void allowExactTiming() },
	]);
}

/** Turns a reminder on by way of `save`, asking for permission the first time. */
async function turnOn(save: (seenAt: number, options: { isOutdated: boolean }) => Promise<boolean>) {
	const { data, loadedAt } = launchesFeed.getState();
	const seenAt = loadedAt ?? Date.now();
	// Judged with the launch that was pressed, before a permission prompt gives the feed time to change.
	const isOutdated = isScheduleOutdated(data?.updated_at, Date.now());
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
	if (!(await save(seenAt, { isOutdated }))) explainUnsaved();
	if (!offeredExactTiming && !(await hasExactTiming())) explainLateAlerts(isOutdated);
	else if (isOutdated) explainOutdated();
}

/** Keeps a second press from starting another permission prompt while the first is up. */
async function onePress(id: string, action: () => Promise<void>) {
	if (busy.has(id)) return;
	busy.add(id);
	try {
		await action();
	} catch (error) {
		explainFailure(error);
	} finally {
		busy.delete(id);
	}
}

const follow = (launch: Launch) =>
	onePress(launch.id, () => turnOn((seenAt, options) => followLaunch(launch, seenAt, options)));

/**
 * While there are reminders from the old schedule, one of them may be for this launch under another ID. Only
 * the person can say, and following both would alert them twice.
 */
function askAboutOldReminders(launch: Launch) {
	Alert.alert(
		"Is this one of your old reminders?",
		"You have reminders saved from the old launch schedule. If one of them is for this launch, replace it so " +
			"that you aren’t alerted twice.",
		[
			{ text: "Cancel", style: "cancel" },
			{ text: "It’s a different launch", onPress: () => void follow(launch) },
			{
				text: "Choose old reminder",
				onPress: () => router.navigate({ pathname: "/launches/[id]", params: { id: launch.id } }),
			},
		],
	);
}

/** Whether an old reminder has a time still to come, or none that holds, so that it could yet alert. */
const mayStillAlert = ({ anchor, moved, paused }: Followed<number>) =>
	!anchor || moved || paused || anchor.time > Date.now();

/** Turns a launch's bell on or off. */
export async function toggleReminder(launch: Launch) {
	await onePress(launch.id, async () => {
		// Every bell shows as off while the list can't be read, so a press then means "on".
		const recovered = await loadOrRecover();
		const { followed, legacy } = getReminderState();
		if (!recovered && followed.some(({ id }) => id === launch.id)) {
			await turnOffReminder(launch.id);
		} else if (legacy.some(mayStillAlert)) {
			askAboutOldReminders(launch);
		} else {
			await turnOn((seenAt, options) => followLaunch(launch, seenAt, options));
		}
	});
}

/**
 * Follows `launch` in place of an old reminder, once the person confirms that's what they mean. `onReplace` is
 * called just before the old one goes.
 */
export function replaceOldReminder(old: Followed<number>, launch: Launch, onReplace?: () => void) {
	// Said before the old alerts go, as nothing may take their place for now.
	let untimed = "";
	if (isScheduleOutdated(launchesFeed.getState().data?.updated_at, Date.now())) {
		untimed = " The schedule is out of date, so there will be no new alerts until a newer one arrives.";
	} else if (!launchAnchor(launch)) {
		untimed = " It has no confirmed time yet, so there will be no alerts until one is announced.";
	}
	Alert.alert(
		"Replace this reminder?",
		`Alerts for “${old.title}” will be turned off, and “${launchTitle(launch)}” followed instead.${untimed}`,
		[
			{ text: "Cancel", style: "cancel" },
			{
				text: "Replace",
				onPress: () =>
					void onePress(launch.id, () =>
						turnOn((seenAt, options) => {
							onReplace?.();
							return replaceReminder(old.id, launch, seenAt, options);
						}),
					),
			},
		],
	);
}
