import * as Notifications from "expo-notifications";
import { AndroidImportance, IosAuthorizationStatus } from "expo-notifications";
import { Platform } from "react-native";

import { isLaunchId } from "@/lib/launches";
import type { Alert, Anchor, PendingAlert, ReminderId } from "@/lib/reminders";
import { colors } from "@/theme";

/** Android lets a person turn each kind of notification on and off, so each has its own channel. */
export const launchChannel = { id: "launch-reminders", name: "Launch reminders" };
export const passChannel = { id: "iss-passes", name: "ISS passes" };
export const voyagerChannel = { id: "voyager-ping", name: "Voyager ping" };
type Channel = typeof launchChannel;

/** Browsers can't schedule local notifications. */
export const remindersSupported = () => Platform.OS !== "web";

/** Android won't show the permission prompt, or a notification, without a channel. */
export async function ensureChannel({ id, name }: Channel = launchChannel): Promise<void> {
	if (Platform.OS !== "android") return;
	await Notifications.setNotificationChannelAsync(id, {
		name,
		importance: AndroidImportance.HIGH,
		lightColor: colors.accent,
	});
}

/** Android lets a person turn off this one kind of notification while the app keeps its permission. */
export async function isChannelOff({ id }: Channel = launchChannel): Promise<boolean> {
	if (Platform.OS !== "android") return false;
	try {
		const channel = await Notifications.getNotificationChannelAsync(id);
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
export async function askForPermission(channel: Channel = launchChannel): Promise<boolean> {
	await ensureChannel(channel);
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

export type HeldAlert = PendingAlert & { launchId?: ReminderId; title?: string; anchor?: Anchor };

/** The launch an alert is about: a number for one from the old schedule, and otherwise a UUID. */
export function alertLaunchId(value: unknown): ReminderId | undefined {
	return typeof value === "number" || isLaunchId(value) ? value : undefined;
}

export async function getPending(): Promise<HeldAlert[]> {
	const requests = await Notifications.getAllScheduledNotificationsAsync();
	return requests.map(({ identifier, content }) => {
		const data = (content.data ?? {}) as Partial<Record<"launchId" | "fireAt" | "signature" | "anchor", unknown>>;
		const anchor = data.anchor as Partial<Anchor> | undefined;
		return {
			identifier,
			title: content.title ?? undefined,
			launchId: alertLaunchId(data.launchId),
			fireAt: typeof data.fireAt === "number" ? data.fireAt : undefined,
			signature: typeof data.signature === "string" ? data.signature : undefined,
			anchor: typeof anchor?.time === "number" && anchor.kind ? (anchor as Anchor) : undefined,
		};
	});
}

interface Notice {
	identifier: string;
	title: string;
	body: string;
	fireAt: number;
	/** Read back from the pending list, to tell whether it still says the right thing. */
	data: Record<string, unknown>;
}

export async function scheduleAt({ identifier, title, body, fireAt, data }: Notice, { id }: Channel) {
	await Notifications.scheduleNotificationAsync({
		identifier,
		content: { title, body, sound: true, data: { fireAt, ...data } },
		trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt, channelId: id },
	});
}

export async function scheduleAlert({ identifier, launchId, fireAt, anchor, title, body, signature }: Alert) {
	// The anchor is enough to rebuild the followed launch, should the saved list be lost.
	const data = { launchId, signature, anchor };
	await scheduleAt({ identifier, title, body, fireAt, data }, launchChannel);
}

export const cancelAlert = (identifier: string) => Notifications.cancelScheduledNotificationAsync(identifier);

/** One refused notification or failed write shouldn't stop the rest. */
export async function attempt(action: () => Promise<unknown>): Promise<boolean> {
	try {
		await action();
		return true;
	} catch (error) {
		if (__DEV__) console.warn(error);
		return false;
	}
}
