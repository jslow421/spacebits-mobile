import { DarkTheme, ThemeProvider } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { StatusBar } from "expo-status-bar";
import { Platform } from "react-native";

import { useReminderRuntime } from "@/reminders/runtime";
import { colors } from "@/theme";

const theme = {
	...DarkTheme,
	colors: {
		...DarkTheme.colors,
		primary: colors.accent,
		background: colors.background,
		card: colors.background,
		text: colors.text,
		border: colors.border,
	},
};

// At their default padding, four tabs don't fit across a phone's browser, and nothing on NativeTabs narrows them.
if (Platform.OS === "web" && typeof document !== "undefined") {
	const style = document.createElement("style");
	style.textContent = '[role="tablist"][aria-label="Main"] [role="tab"] { padding: 0 12px; }';
	document.head.appendChild(style);
}

export default function RootLayout() {
	useReminderRuntime();

	return (
		<ThemeProvider value={theme}>
			<StatusBar style="light" />
			<NativeTabs
				backgroundColor={colors.background}
				tintColor={colors.accent}
				indicatorColor="rgba(83, 234, 253, 0.16)"
			>
				<NativeTabs.Trigger name="launches">
					<NativeTabs.Trigger.Label>Launches</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="calendar" md="rocket_launch" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="asteroids">
					<NativeTabs.Trigger.Label>Asteroids</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="globe.americas.fill" md="public" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="people">
					<NativeTabs.Trigger.Label>People</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="iss">
					<NativeTabs.Trigger.Label>ISS</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="antenna.radiowaves.left.and.right" md="satellite_alt" />
				</NativeTabs.Trigger>
			</NativeTabs>
		</ThemeProvider>
	);
}
