import { Stack } from "expo-router";

import { TabStack } from "@/components/tab-stack";

export default function TonightLayout() {
	return (
		<TabStack>
			<Stack.Screen name="index" options={{ title: "Tonight", headerLargeTitle: true }} />
		</TabStack>
	);
}
