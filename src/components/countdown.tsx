import { StyleSheet, Text, View } from "react-native";

import { countdown } from "@/lib/launches";
import { colors } from "@/theme";

const units = ["days", "hours", "minutes", "seconds"] as const;

interface Props {
	until: number;
	now: number;
	/** What `until` is: liftoff, only the opening of the launch window, or a ping's arrival. */
	target?: "liftoff" | "window" | "arrival";
}

export function CountdownTimer({ until, now, target = "liftoff" }: Props) {
	const left = countdown(until, now);
	const lead = { liftoff: "Launches in", window: "Launch window opens in", arrival: "Arrives in" }[target];
	return (
		<View
			accessible
			accessibilityRole="timer"
			accessibilityLabel={`${lead} ${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}
			style={styles.timer}
		>
			{target === "window" && <Text style={styles.caption}>Until the launch window opens</Text>}
			<View style={styles.row}>
				{units.map((unit) => (
					<View key={unit} style={styles.unit}>
						<Text style={styles.value} maxFontSizeMultiplier={1.3}>
							{String(left[unit]).padStart(2, "0")}
						</Text>
						<Text style={styles.label} maxFontSizeMultiplier={1.2} numberOfLines={1}>
							{unit}
						</Text>
					</View>
				))}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	timer: { gap: 8 },
	caption: { color: colors.muted, fontSize: 14 },
	row: { flexDirection: "row", gap: 8 },
	unit: {
		flex: 1,
		alignItems: "center",
		paddingVertical: 10,
		borderRadius: 12,
		borderCurve: "continuous",
		backgroundColor: "rgba(83, 234, 253, 0.08)",
	},
	value: { color: colors.text, fontSize: 28, fontWeight: "600", fontVariant: ["tabular-nums"] },
	label: { color: colors.muted, fontSize: 12 },
});
