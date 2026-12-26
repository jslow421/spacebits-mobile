import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

// Keeps the home screen underneath a ping that was opened from an alert.
export const unstable_settings = { anchor: "index" };

export default function TonightLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "Tonight", headerLargeTitle: true }} />
			<Stack.Screen name="voyager" options={{ title: "Voyager 1" }} />
		</TabStack>
	);
}
