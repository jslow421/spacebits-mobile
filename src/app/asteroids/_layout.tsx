import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

export default function AsteroidsLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "Asteroids", headerLargeTitle: true }} />
		</TabStack>
	);
}
