import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { useIssState } from "@/iss/store";
import { togglePassAlerts } from "@/iss/toggle";
import { remindersSupported } from "@/reminders/notifications";
import { allowExactTiming, openSettings } from "@/reminders/toggle";
import { colors } from "@/theme";

function Action({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}>
			<Text style={styles.action}>{label}</Text>
		</Pressable>
	);
}

/** The switch for the saved place, and what will and won't happen, going by what the system is holding. */
export function PassAlerts({ now }: { now: number }) {
	const { alertsOn, forecast, held, missing, permitted, exact, channelOff } = useIssState();
	if (!remindersSupported()) return null;

	function status() {
		if (!alertsOn) return <Text style={styles.text}>Get an alert 10 minutes before each visible pass.</Text>;
		if (!permitted || channelOff) {
			return (
				<>
					<Text style={styles.warning}>
						{permitted
							? "“ISS passes” notifications are turned off, so no alerts will arrive."
							: "Notifications are turned off for SpaceBits, so no alerts will arrive."}
					</Text>
					<Action label="Open Settings" onPress={openSettings} />
				</>
			);
		}
		if (!forecast) return <Text style={styles.text}>Alerts will be set once the passes are calculated.</Text>;
		if (!held) return <Text style={styles.text}>Setting alerts…</Text>;
		const set = held.filter((fireAt) => fireAt > now).length;
		const failed = missing.filter((fireAt) => fireAt > now).length;
		return (
			<>
				{set > 0 && (
					<Text style={styles.alert}>
						{set === 1 ? "An alert is set for the next pass" : `Alerts are set for the next ${set} passes`},
						10 minutes before.
					</Text>
				)}
				{failed > 0 && (
					<Text style={styles.warning}>
						Couldn’t set {failed === 1 ? "1 alert" : `${failed} alerts`}. Open the app again to retry.
					</Text>
				)}
				{!set && !failed && <Text style={styles.text}>No passes are left to set alerts for.</Text>}
				<Text style={styles.text}>
					Predictions only change when the app refreshes. It tries in the background, but opening the app is
					the only sure way.
				</Text>
				{!exact && (
					<>
						<Text style={styles.warning}>
							Alerts may arrive late, because Android isn’t allowing exact alarms.
						</Text>
						<Action label="Allow exact timing" onPress={() => void allowExactTiming()} />
					</>
				)}
			</>
		);
	}

	return (
		<View style={styles.card}>
			<View style={styles.header}>
				<Text style={styles.title} accessibilityRole="header">
					Pass alerts
				</Text>
				<Switch
					accessibilityLabel="ISS pass alerts"
					value={alertsOn}
					onValueChange={(on) => void togglePassAlerts(on)}
					trackColor={{ true: colors.accent }}
				/>
			</View>
			{status()}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		padding: 16,
		gap: 8,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
	title: { color: colors.text, fontSize: 18, fontWeight: "600" },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	alert: { color: colors.text, fontSize: 16, lineHeight: 22 },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	action: { color: colors.accent, fontSize: 15, fontWeight: "600" },
});
