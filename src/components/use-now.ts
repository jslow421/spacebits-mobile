import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";

/** The current time, ticking each second while the screen is visible. */
export function useNow(): number {
	const isFocused = useIsFocused();
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		if (!isFocused) return;
		const tick = () => setNow(Date.now());
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [isFocused]);

	return now;
}
