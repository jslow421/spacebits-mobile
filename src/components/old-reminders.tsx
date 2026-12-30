import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { legacyLaunchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { formatDayAndTime } from "@/lib/format";
import type { Followed } from "@/lib/reminders";
import { remindersSupported } from "@/reminders/notifications";
import { useReminders, type ReminderState } from "@/reminders/store";
import { replaceOldReminder, turnOffReminder } from "@/reminders/toggle";
import { colors } from "@/theme";

/** What will and won't happen for a reminder saved from the old schedule, going by what the system holds. */
export function oldReminderStatus(
	{ id, anchor, moved, paused }: Followed<number>,
	{ alerts, permitted, channelOff }: ReminderState,
	now: number,
): string {
	if (paused) {
		return "Alerts are paused: the old schedule can’t be checked any more, so its time may be wrong.";
	}
	if (moved) return "Moved or pulled from the old schedule, so its alerts are off.";
	if (!anchor) return "No time was announced, so no alerts are set.";
	const event = anchor.kind === "liftoff" ? "Liftoff" : "The launch window opening";
	const when = `${event} was last listed for ${formatDayAndTime(anchor.time)}.`;
	if (!permitted || channelOff) return `${when} Notifications are off, so no alerts will arrive.`;
	const held = alerts[id];
	if (!held) return `${when} Checking alerts…`;
	const count = held.filter(({ fireAt }) => fireAt > now).length;
	if (!count) return `${when} No alerts are left to arrive.`;
	return `${when} ${count === 1 ? "1 alert is" : `${count} alerts are`} still set.`;
}

export function TurnOff({ entry, onPress }: { entry: Followed; onPress?: () => void }) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`Turn off reminders for ${entry.title}`}
			onPress={() => {
				onPress?.();
				void turnOffReminder(entry.id);
			}}
			hitSlop={12}
		>
			<Text style={styles.action}>Turn off</Text>
		</Pressable>
	);
}

/**
 * Reminders that an earlier version saved from the old schedule. Nothing links its launches to the new ones,
 * so each stays until the person replaces it or turns it off.
 */
export function OldReminders({ now }: { now: number }) {
	const reminders = useReminders();
	const { legacy } = reminders;
	useFeed(legacyLaunchesFeed, { enabled: remindersSupported() && legacy.length > 0 });
	if (!remindersSupported() || !legacy.length) return null;

	return (
		<View style={styles.card}>
			<Text style={styles.heading} accessibilityRole="header">
				Reminders from the old schedule
			</Text>
			<Text style={styles.status}>
				SpaceBits has a new launch schedule, which can’t be matched to these automatically. Choose the same
				launch on the new one, or turn the reminder off.
			</Text>
			{legacy.map((entry) => (
				<View key={entry.id} style={styles.row}>
					<Link href={{ pathname: "/launches/[id]", params: { id: String(entry.id) } }} asChild>
						<Pressable accessibilityRole="button" style={styles.text}>
							<Text style={styles.title}>{entry.title}</Text>
							<Text style={styles.status}>{oldReminderStatus(entry, reminders, now)}</Text>
							<Text style={styles.action}>Find on the new schedule</Text>
						</Pressable>
					</Link>
					<TurnOff entry={entry} />
				</View>
			))}
		</View>
	);
}

/** On a launch's screen: the old reminders that the person may say are for this launch. */
export function ReplaceOldReminder({ launch }: { launch: Launch }) {
	const { legacy } = useReminders();
	if (!remindersSupported() || !legacy.length) return null;

	return (
		<View style={styles.card}>
			<Text style={styles.heading} accessibilityRole="header">
				Old reminders
			</Text>
			<Text style={styles.status}>
				If one of these is for this launch, replace it so that you aren’t alerted twice.
			</Text>
			{legacy.map((entry) => (
				<Pressable
					key={entry.id}
					accessibilityRole="button"
					onPress={() => replaceOldReminder(entry, launch)}
					hitSlop={8}
				>
					<Text style={styles.action}>Replace “{entry.title}”</Text>
				</Pressable>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		padding: 16,
		gap: 16,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	heading: { color: colors.text, fontSize: 18, fontWeight: "600" },
	row: { flexDirection: "row", alignItems: "center", gap: 12 },
	text: { flex: 1, gap: 2 },
	title: { color: colors.text, fontSize: 16, fontWeight: "600" },
	status: { color: colors.muted, fontSize: 14, lineHeight: 20 },
	action: { color: colors.accent, fontSize: 15, fontWeight: "600" },
});
