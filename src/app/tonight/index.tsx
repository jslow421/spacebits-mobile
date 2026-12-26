import { useIsFocused } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { issFeed, launchesFeed, neoFeed, spaceWeatherFeed } from "@/api/feeds";
import { RefreshScreen } from "@/components/refresh-screen";
import { TonightAsteroid } from "@/components/tonight-asteroid";
import { TonightAurora } from "@/components/tonight-aurora";
import { TonightLaunches } from "@/components/tonight-launches";
import { TonightPass } from "@/components/tonight-pass";
import { TonightVoyager } from "@/components/tonight-voyager";
import { useNow } from "@/components/use-now";
import { getIssState, loadIss } from "@/iss/store";
import { formatDayAndTime } from "@/lib/format";
import { getLocalNight } from "@/lib/night";
import { attempt } from "@/reminders/notifications";
import { colors } from "@/theme";

/** The trajectory is large and only matters for a saved place. */
async function refreshPasses() {
	await loadIss();
	if (getIssState().place) await issFeed.refresh();
}

const refresh = () =>
	Promise.all([attempt(refreshPasses), spaceWeatherFeed.refresh(), launchesFeed.refresh(), neoFeed.refresh()]);

/** For browsers, where pulling down does nothing. */
function RefreshButton() {
	const [isRefreshing, setIsRefreshing] = useState(false);

	async function press() {
		setIsRefreshing(true);
		await refresh();
		setIsRefreshing(false);
	}

	return (
		<Pressable
			accessibilityRole="button"
			disabled={isRefreshing}
			onPress={() => void press()}
			hitSlop={12}
			style={({ pressed }) => (pressed || isRefreshing) && styles.dimmed}
		>
			<Text style={styles.refresh}>{isRefreshing ? "Refreshing…" : "Refresh"}</Text>
		</Pressable>
	);
}

export default function TonightScreen() {
	const isFocused = useIsFocused();
	const [wasShown, setWasShown] = useState(isFocused);
	if (isFocused && !wasShown) setWasShown(true);
	// Everything that depends on which night it is follows from this, so it moves on at 06:00 by itself.
	const now = useNow();
	const night = getLocalNight(now);

	// Every tab is mounted at once. Until this one is opened, as when an alert starts the app, it draws nothing.
	if (!wasShown) return null;

	return (
		<RefreshScreen onRefresh={refresh}>
			<View style={styles.top}>
				<Text style={styles.night}>
					Tonight is {formatDayAndTime(night.start)} to {formatDayAndTime(night.end)}.
				</Text>
				{Platform.OS === "web" && <RefreshButton />}
			</View>
			<TonightPass now={now} night={night} />
			<TonightAurora now={now} night={night} />
			<TonightLaunches now={now} night={night} />
			<TonightAsteroid />
			<TonightVoyager now={now} />
		</RefreshScreen>
	);
}

const styles = StyleSheet.create({
	top: { flexDirection: "row", alignItems: "center", gap: 12 },
	night: { flex: 1, color: colors.muted, fontSize: 15, lineHeight: 21 },
	refresh: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	dimmed: { opacity: 0.6 },
});
