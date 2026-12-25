import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { Platform } from "react-native";

import { colors } from "@/theme";

/** Native tabs have no header of their own, so each tab holds a stack that supplies one. */
export function TabStack({ children }: { children: ReactNode }) {
	return (
		<Stack
			screenOptions={{
				headerStyle: { backgroundColor: colors.background },
				headerTintColor: colors.accent,
				headerTitleStyle: { color: colors.text },
				headerShadowVisible: false,
				contentStyle: { backgroundColor: colors.background },
				// On web the tab bar floats over the header and would cover the title. The selected tab names the screen.
				...(Platform.OS === "web" && { headerTitle: () => null }),
			}}
		>
			{children}
		</Stack>
	);
}
