import * as Notifications from "expo-notifications";
import { AndroidImportance, IosAuthorizationStatus } from "expo-notifications";
import { Platform } from "react-native";

import type { Alert, Anchor, PendingAlert } from "@/lib/reminders";
import { colors } from "@/theme";

const channelId = "launch-reminders";

/** Browsers can't schedule local notifications. */
export const remindersSupported = () => Platform.OS !== "web";

/** Android won't show the permission prompt, or a notification, without a channel. */
export async function ensureChannel(): Promise<void> {
	if (Platform.OS !== "android") return;
	await Notifications.setNotificationChannelAsync(channelId, {
		name: "Launch reminders",
		importance: AndroidImportance.HIGH,
		lightColor: colors.accent,
	});
}

/** Android lets a person turn off this one kind of notification while the app keeps its permission. */
export async function isChannelOff(): Promise<boolean> {
	if (Platform.OS !== "android") return false;
	try {
		const channel = await Notifications.getNotificationChannelAsync(channelId);
		return channel?.importance === AndroidImportance.NONE;
	} catch (error) {
		if (__DEV__) console.warn(error);
		return false;
	}
}

function allows(permission: Notifications.NotificationPermissionsStatus): boolean {
	return permission.status === "granted" || permission.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

export async function hasPermission(): Promise<boolean> {
	return allows(await Notifications.getPermissionsAsync());
}

/** Prompts if the system still allows it. */
export async function askForPermission(): Promise<boolean> {
	await ensureChannel();
	const current = await Notifications.getPermissionsAsync();
	if (allows(current)) return true;
	if (!current.canAskAgain) return false;
	return allows(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } }));
}

/** Whether alerts will arrive on time. Android 14 and later deny this until the person allows it. */
export async function hasExactTiming(): Promise<boolean> {
	if (Platform.OS !== "android") return true;
	try {
		return (await Notifications.getExactAlarmPermissionsAsync()).granted;
	} catch (error) {
		// Not being able to ask is no reason to set no alerts at all.
		if (__DEV__) console.warn(error);
		return true;
	}
}

/** Opens the system setting, and resolves once the person comes back. */
export async function requestExactTiming(): Promise<void> {
	await Notifications.requestExactAlarmPermissionsAsync();
}

export type HeldAlert = PendingAlert & { launchId?: number; title?: string; anchor?: Anchor };

export async function getPending(): Promise<HeldAlert[]> {
	const requests = await Notifications.getAllScheduledNotificationsAsync();
	return requests.map(({ identifier, content }) => {
		const data = (content.data ?? {}) as Partial<Record<"launchId" | "fireAt" | "signature" | "anchor", unknown>>;
		const anchor = data.anchor as Partial<Anchor> | undefined;
		return {
			identifier,
			title: content.title ?? undefined,
			launchId: typeof data.launchId === "number" ? data.launchId : undefined,
			fireAt: typeof data.fireAt === "number" ? data.fireAt : undefined,
			signature: typeof data.signature === "string" ? data.signature : undefined,
			anchor: typeof anchor?.time === "number" && anchor.kind ? (anchor as Anchor) : undefined,
		};
	});
}

export async function scheduleAlert({ identifier, launchId, fireAt, anchor, title, body, signature }: Alert) {
	await Notifications.scheduleNotificationAsync({
		identifier,
		// The anchor is enough to rebuild the followed launch, should the saved list be lost.
		content: { title, body, sound: true, data: { launchId, fireAt, signature, anchor } },
		trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt, channelId },
	});
}

export const cancelAlert = (identifier: string) => Notifications.cancelScheduledNotificationAsync(identifier);
