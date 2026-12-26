import { Alert } from "react-native";

import { freshnessOf, type Estimate } from "@/lib/voyager";
import { askForPermission, attempt, remindersSupported, voyagerChannel } from "@/reminders/notifications";
import { explainUnsaved } from "@/reminders/toggle";

import { startPing } from "./store";

let busy = false;

/** Sends a simulated ping, asking first for permission to say when it arrives. */
export async function sendPing(estimate: Estimate) {
	// A second press while the permission prompt is up would start another one.
	if (busy || freshnessOf(estimate, Date.now()) === "expired") return;
	busy = true;
	try {
		// The ping goes either way. The screen says when no alert will come.
		if (remindersSupported()) await attempt(() => askForPermission(voyagerChannel));
		if (!(await startPing(estimate.oneWayLightTimeSeconds))) explainUnsaved();
	} catch (error) {
		if (__DEV__) console.warn(error);
		Alert.alert("Couldn’t send the ping", "Please try again.");
	} finally {
		busy = false;
	}
}
