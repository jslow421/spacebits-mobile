import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** iOS can report nothing, or "unknown", for a moment while the app starts. */
const isActive = (status: string | null | undefined) => status !== "background" && status !== "inactive";

/** Whether the app is the one in use. */
export function useAppActive(): boolean {
	const [active, setActive] = useState(() => isActive(AppState.currentState));

	useEffect(() => {
		const subscription = AppState.addEventListener("change", (status) => setActive(isActive(status)));
		return () => subscription.remove();
	}, []);

	return active;
}
