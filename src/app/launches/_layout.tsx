import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

// Keeps the list underneath a launch that was opened from a link.
export const unstable_settings = { anchor: "index" };

export default function LaunchesLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "Launches", headerLargeTitle: true }} />
			<Stack.Screen name="results" options={{ title: "Results" }} />
			<Stack.Screen name="[id]" options={{ title: "" }} />
		</TabStack>
	);
}
