import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { loadPing, syncPing, usePingState } from "./store";

/** Reads the saved ping and checks its alert, on starting and on coming back to the app. */
export function usePingSync() {
	useEffect(() => {
		const start = () => void loadPing().then(syncPing, (error: unknown) => __DEV__ && console.warn(error));
		start();
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") start();
		});
		return () => subscription.remove();
	}, []);
}

/** Whether a ping is on its way. Changes by itself when it arrives. */
export function usePingInFlight() {
	const { isLoaded, ping } = usePingState();
	const [now, setNow] = useState(() => Date.now());
	const arrivesAt = ping?.arrivesAt;

	useEffect(() => {
		if (arrivesAt === undefined) return;
		let timer: ReturnType<typeof setTimeout>;
		// A timer can fire a moment early by the clock, which mustn't leave the ping in flight.
		const arrive = () => setNow(Math.max(Date.now(), arrivesAt));
		// The clock may have been changed since it was last read, and Android's timers stop in deep sleep.
		function check() {
			setNow(Date.now());
			clearTimeout(timer);
			timer = setTimeout(arrive, Math.max(0, arrivesAt! - Date.now()));
		}
		check();
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") check();
		});
		return () => {
			clearTimeout(timer);
			subscription.remove();
		};
	}, [arrivesAt]);

	return { isLoaded, isInFlight: arrivesAt !== undefined && arrivesAt > now };
}
