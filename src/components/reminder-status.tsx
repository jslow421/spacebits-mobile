import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatDayAndTime } from "@/lib/format";
import { offsets, type Anchor } from "@/lib/reminders";
import { remindersSupported } from "@/reminders/notifications";
import { useReminders } from "@/reminders/store";
import { allowExactTiming, openSettings } from "@/reminders/toggle";
import { colors } from "@/theme";

function Action({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}>
			<Text style={styles.action}>{label}</Text>
		</Pressable>
	);
}

interface Props {
	id: string;
	/** The confirmed time in the schedule on screen, if there is one. */
	anchor?: Anchor;
	/** True when that schedule says the launch is on hold. */
	isOnHold?: boolean;
	now: number;
	/** What turns the reminder on or off. */
	control: ReactNode;
	/** False when the feed no longer holds this launch, so a change to its time can't be seen. */
	isListed?: boolean;
	/** True when that schedule is too old for the app to move alerts by. */
	isOutdated?: boolean;
}

/** Says what will and won't happen for one launch, going by what the system is actually holding. */
export function ReminderStatus({
	id,
	anchor,
	now,
	control,
	isListed = true,
	isOnHold = false,
	isOutdated = false,
}: Props) {
	const { followed, alerts, permitted, exact, channelOff } = useReminders();
	if (!remindersSupported()) return null;

	const entry = followed.find((candidate) => candidate.id === id);
	const time = entry ? entry.anchor : anchor;
	const event = time?.kind === "window" ? "the launch window opens" : "liftoff";
	const waiting = "The schedule is out of date, so alerts won’t change until a newer one arrives.";

	function status() {
		if (!entry) {
			return (
				<Text style={styles.text}>
					Turn on the bell for alerts 24 hours, 1 hour and 10 minutes before {event}.
					{!anchor && " No time is confirmed yet."}
				</Text>
			);
		}
		if (entry.moved) {
			return (
				<Text style={styles.warning}>
					This launch was moved or pulled from the schedule, so its alerts are off.{" "}
					{isOutdated ? waiting : "They’re set again if it’s listed with a confirmed time."}
				</Text>
			);
		}
		if (!permitted || channelOff) {
			return (
				<>
					<Text style={styles.warning}>
						{permitted
							? "“Launch reminders” notifications are turned off, so no alerts will arrive."
							: "Notifications are turned off for SpaceBits, so no alerts will arrive."}
					</Text>
					<Action label="Open Settings" onPress={openSettings} />
				</>
			);
		}
		if (!time) {
			if (isOutdated) return <Text style={styles.text}>No alerts are set. {waiting}</Text>;
			return (
				<Text style={styles.text}>
					{isOnHold ? "This launch is on hold, so no alerts are set." : "No time is confirmed."} The bell
					stays on, and alerts will be set once a time is confirmed. The app has to refresh to notice. It
					tries in the background, but opening the app is the only sure way.
				</Text>
			);
		}

		const held = alerts[id];
		if (!held) return <Text style={styles.text}>Setting alerts…</Text>;
		const upcoming = held.filter(({ fireAt }) => fireAt > now);
		const missing = offsets.filter(
			({ key, before }) => time.time - before > now + 5_000 && !held.some(({ offset }) => offset === key),
		);
		return (
			<>
				{upcoming.length > 0 && <Text style={styles.text}>Alerts set before {event}:</Text>}
				{upcoming.map(({ offset, fireAt }) => (
					<Text key={offset} style={styles.alert}>
						{offsets.find(({ key }) => key === offset)?.label} before · {formatDayAndTime(fireAt)}
					</Text>
				))}
				{missing.length > 0 && (
					<Text style={styles.warning}>
						Couldn’t set the alert {missing.map(({ label }) => label).join(", ")} before. Open the app again
						to retry.
					</Text>
				)}
				{!upcoming.length && !missing.length && (
					<Text style={styles.text}>No alerts are left to set for this time.</Text>
				)}
				{isListed ? (
					<Text style={styles.text}>
						{isOutdated ? waiting : "If the time changes, alerts move once the app has refreshed."}
					</Text>
				) : (
					upcoming.length > 0 && (
						<Text style={styles.text}>
							A change to this launch’s time can’t be seen while it isn’t listed. Alerts stay at the time
							last listed.
						</Text>
					)
				)}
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
					Reminders
				</Text>
				{control}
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
