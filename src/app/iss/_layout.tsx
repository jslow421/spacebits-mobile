import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

export default function IssLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "ISS passes", headerLargeTitle: true }} />
		</TabStack>
	);
}
