import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

// Keeps the list underneath a guide that was opened from an alert.
export const unstable_settings = { anchor: "index" };

export default function IssLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "ISS passes", headerLargeTitle: true }} />
			<Stack.Screen name="guide" options={{ title: "Point me there" }} />
		</TabStack>
	);
}
