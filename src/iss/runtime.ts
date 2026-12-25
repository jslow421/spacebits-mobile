import { useEffect } from "react";
import { AppState } from "react-native";

import { issFeed } from "@/api/feeds";

import { getIssState, loadIss, refetchAfter, syncPassAlerts, updateForecast, watchIssFeed } from "./store";

/** Catches up on passing time and changed permissions, on starting and on coming back to the app. */
function resume() {
	void syncPassAlerts();
	void updateForecast();
	const { alertsOn, forecast } = getIssState();
	// Without alerts, the ISS tab loads what it needs when it is opened.
	if (alertsOn && (!forecast || Date.now() - forecast.loadedAt > refetchAfter)) issFeed.refreshIfStale();
}

export function usePassSync() {
	useEffect(() => {
		const unwatch = watchIssFeed();
		const start = () => void loadIss().then(resume, (error: unknown) => __DEV__ && console.warn(error));
		start();
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") start();
		});
		return () => {
			unwatch();
			subscription.remove();
		};
	}, []);
}
