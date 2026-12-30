import * as Notifications from "expo-notifications";
import { useRootNavigationState, useRouter } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { launchesFeed, legacyLaunchesFeed } from "@/api/feeds";
import { useAppActive } from "@/components/use-app-active";
import { usePassSync } from "@/iss/runtime";
import { useIssState } from "@/iss/store";
import { alertPassStart, isPassAlert } from "@/lib/iss/alerts";
import { isPingAlert } from "@/lib/voyager";
import { usePingInFlight, usePingSync } from "@/voyager/runtime";
import { watchWidgetFeed, widgetSupported } from "@/widget/update";

import { alertsInterval, setBackgroundRefresh, widgetInterval } from "./background";
import { alertLaunchId, remindersSupported } from "./notifications";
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
		/** No screen needs the old schedule to be loaded, so this does, while reminders from it remain. */
		const refreshFeeds = () => {
			const { followed, legacy } = getReminderState();
			if (followed.length) launchesFeed.refreshIfStale();
			if (legacy.length) legacyLaunchesFeed.refreshIfStale();
		};
		void syncReminders().then(refreshFeeds);
		const subscription = AppState.addEventListener("change", (status) => {
			if (status !== "active") return;
			void syncReminders();
			refreshFeeds();
		});
		return () => {
			unwatch();
			subscription.remove();
		};
	}, []);
}

/**
 * The background task runs while launch reminders or pass alerts are on, or a ping is on its way. Where there
 * can be a widget it also runs without any of them, less often, as there's no telling whether one has been
 * placed.
 */
function useBackgroundRegistration() {
	const reminders = useReminders();
	const passes = useIssState();
	const ping = usePingInFlight();
	const active = useAppActive();
	const hasLaunches = reminders.followed.length > 0 || reminders.legacy.length > 0;
	const hasAlerts = hasLaunches || passes.alertsOn || ping.isInFlight;
	// Turning it down or off has to wait until all three are known to be off, and until the app is in use. The task
	// can drop the last bell itself, and changing its registration while it runs loses or cancels that run.
	const isKnown = reminders.isLoaded && passes.isLoaded && ping.isLoaded;
	const minutes = hasAlerts ? alertsInterval : widgetSupported() ? widgetInterval : undefined;

	useEffect(() => {
		if (hasAlerts || (isKnown && active)) void setBackgroundRefresh(minutes);
	}, [hasAlerts, isKnown, active, minutes]);
}

let opened: string | undefined;

function open(router: ReturnType<typeof useRouter>, response: Notifications.NotificationResponse) {
	const { date, request } = response.notification;
	const id = alertLaunchId(request.content.data?.launchId);
	const isPass = isPassAlert(request.identifier);
	const isPing = isPingAlert(request.identifier);
	if (id === undefined && !isPass && !isPing) return;
	// A cold start can report the same tap both as the last response and to the listener.
	const tap = `${request.identifier} ${date}`;
	if (tap === opened) return;
	opened = tap;
	// The system remembers the last tap, and would otherwise report it again on the next start.
	Notifications.clearLastNotificationResponse();
	if (isPing) {
		router.navigate("/tonight/voyager", { withAnchor: true });
	} else if (isPass) {
		const start = alertPassStart(request.identifier);
		router.navigate({ pathname: "/iss/guide", params: { start } }, { withAnchor: true });
	} else {
		router.navigate({ pathname: "/launches/[id]", params: { id: id! } }, { withAnchor: true });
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

function useWidgetSync() {
	useEffect(() => {
		if (widgetSupported()) return watchWidgetFeed();
	}, []);
}

export function useReminderRuntime() {
	useReminderSync();
	useWidgetSync();
	usePassSync();
	usePingSync();
	useBackgroundRegistration();
	useOpenFromNotification();
}
