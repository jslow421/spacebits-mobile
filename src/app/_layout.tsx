import { DarkTheme, ThemeProvider } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { StatusBar } from "expo-status-bar";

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
			</NativeTabs>
		</ThemeProvider>
	);
}
