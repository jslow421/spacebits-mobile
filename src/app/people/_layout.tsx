import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

export default function PeopleLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "People", headerLargeTitle: true }} />
		</TabStack>
	);
}
