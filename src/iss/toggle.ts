import { Alert } from "react-native";

import type { Coordinates } from "@/lib/iss/location";
import { askForPermission, hasExactTiming, isChannelOff, passChannel } from "@/reminders/notifications";
import { allowExactTiming, explainBlocked, explainUnsaved } from "@/reminders/toggle";

import { setAlertsOn, setPlace } from "./store";

let busy = false;
let offeredExactTiming = false;

function explainFailure(error: unknown) {
	if (__DEV__) console.warn(error);
	Alert.alert("Couldn’t save that change", "Please try again.");
}

/** Saves a viewing place, or clears it. */
export async function changePlace(place?: Coordinates) {
	try {
		if (!(await setPlace(place))) explainUnsaved();
	} catch (error) {
		explainFailure(error);
	}
}

/** Turns pass alerts on or off, asking for permission when they are turned on. */
export async function togglePassAlerts(on: boolean) {
	// A second press while the permission prompt is up would start another one.
	if (busy) return;
	busy = true;
	try {
		if (on) {
			if (!(await askForPermission(passChannel))) {
				explainBlocked(
					"Notifications are off",
					"Allow notifications for SpaceBits in Settings to get ISS pass alerts.",
				);
				return;
			}
			if (await isChannelOff(passChannel)) {
				explainBlocked(
					"ISS pass alerts are off",
					"Turn on “ISS passes” in the notification settings for SpaceBits to get alerts.",
				);
				return;
			}
		}
		if (!(await setAlertsOn(on))) explainUnsaved();
		if (on && !offeredExactTiming && !(await hasExactTiming())) {
			offeredExactTiming = true;
			Alert.alert(
				"Alerts may arrive late",
				"Android isn’t letting SpaceBits set exact alarms. Pass alerts are on, but may arrive after their time.",
				[
					{ text: "Not now", style: "cancel" },
					{ text: "Allow exact timing", onPress: () => void allowExactTiming() },
				],
			);
		}
	} catch (error) {
		explainFailure(error);
	} finally {
		busy = false;
	}
}
