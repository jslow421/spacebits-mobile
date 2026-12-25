import * as Notifications from "expo-notifications";
import { useRootNavigationState, useRouter } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { launchesFeed } from "@/api/feeds";
import { usePassSync } from "@/iss/runtime";
import { useIssState } from "@/iss/store";
import { alertPassStart, isPassAlert } from "@/lib/iss/alerts";

import { setBackgroundRefresh } from "./background";
import { remindersSupported } from "./notifications";
import { getReminderState, syncReminders, useReminders, watchLaunchFeed } from "./store";

if (remindersSupported()) {
	// Without this, an alert that fires while the app is open is silently dropped.
	Notifications.setNotificationHandler({
		handleNotification: async () => ({
			shouldShowBanner: true,
			shouldShowList: true,
			shouldPlaySound: true,
			shouldSetBadge: false,
		}),
	});
}

function useReminderSync() {
	useEffect(() => {
		if (!remindersSupported()) return;
		const unwatch = watchLaunchFeed();
		void syncReminders();
		const subscription = AppState.addEventListener("change", (status) => {
			if (status !== "active") return;
			void syncReminders();
			if (getReminderState().followed.length) launchesFeed.refreshIfStale();
		});
		return () => {
			unwatch();
			subscription.remove();
		};
	}, []);
}

/** The background task runs while either launch reminders or pass alerts are on. */
function useBackgroundRegistration() {
	const reminders = useReminders();
	const passes = useIssState();
	const isWanted = reminders.followed.length > 0 || passes.alertsOn;
	// Turning it off has to wait until both are known to be off.
	const isKnown = reminders.isLoaded && passes.isLoaded;

	useEffect(() => {
		if (isWanted || isKnown) void setBackgroundRefresh(isWanted);
	}, [isWanted, isKnown]);
}

let opened: string | undefined;

function open(router: ReturnType<typeof useRouter>, response: Notifications.NotificationResponse) {
	const { date, request } = response.notification;
	const id = request.content.data?.launchId;
	const isPass = isPassAlert(request.identifier);
	if (typeof id !== "number" && !isPass) return;
	// A cold start can report the same tap both as the last response and to the listener.
	const tap = `${request.identifier} ${date}`;
	if (tap === opened) return;
	opened = tap;
	// The system remembers the last tap, and would otherwise report it again on the next start.
	Notifications.clearLastNotificationResponse();
	if (isPass) {
		const start = alertPassStart(request.identifier);
		router.navigate({ pathname: "/iss/guide", params: { start } }, { withAnchor: true });
	} else {
		router.navigate({ pathname: "/launches/[id]", params: { id: id as number } }, { withAnchor: true });
	}
}

/** Opens what a tapped alert is about, whether or not the app was running. */
function useOpenFromNotification() {
	// Not the imported `router`, which may not be ready when a tap has started the app.
	const router = useRouter();
	const canNavigate = Boolean(useRootNavigationState()?.key);

	useEffect(() => {
		if (!canNavigate || !remindersSupported()) return;
		const subscription = Notifications.addNotificationResponseReceivedListener((response) =>
			open(router, response),
		);
		const last = Notifications.getLastNotificationResponse();
		if (last) open(router, last);
		return () => subscription.remove();
	}, [canNavigate, router]);
}

export function useReminderRuntime() {
	useReminderSync();
	usePassSync();
	useBackgroundRegistration();
	useOpenFromNotification();
}
