import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatDayAndTime } from "@/lib/format";
import { colors } from "@/theme";
import { usePingState } from "@/voyager/store";

import { TonightSection, tonightStyles } from "./tonight-section";

/** The way into the Voyager ping, saying where the last one has got to. */
export function TonightVoyager({ now }: { now: number }) {
	const { ping } = usePingState();

	function status() {
		if (!ping) return "See how long a signal would take to reach Voyager 1.";
		const when = formatDayAndTime(ping.arrivesAt);
		return now < ping.arrivesAt ? `Your ping arrives ${when}.` : `Your ping arrived ${when}.`;
	}

	return (
		<TonightSection title="Ping Voyager">
			<View style={tonightStyles.card}>
				<Text style={tonightStyles.value}>{status()}</Text>
				<Text style={tonightStyles.footnote}>A simulation. Nothing is really transmitted.</Text>
				<Link href="/tonight/voyager" asChild>
					<Pressable accessibilityRole="link" hitSlop={12}>
						<Text style={styles.action}>Open Voyager 1</Text>
					</Pressable>
				</Link>
			</View>
		</TonightSection>
	);
}

const styles = StyleSheet.create({
	action: { color: colors.accent, fontSize: 15, fontWeight: "600", marginTop: 6 },
});
