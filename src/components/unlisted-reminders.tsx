import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Launch } from "@/api/models";
import { formatDayAndTime } from "@/lib/format";
import type { Followed } from "@/lib/reminders";
import { remindersSupported } from "@/reminders/notifications";
import { useReminders, type ReminderState } from "@/reminders/store";
import { turnOffReminder } from "@/reminders/toggle";
import { colors } from "@/theme";

function status({ id, anchor, moved }: Followed, { alerts, permitted, channelOff }: ReminderState, now: number) {
	if (moved) return "Moved or pulled from the schedule. Its alerts are off until it’s listed again.";
	if (!anchor) return "No time is confirmed, so no alerts are set.";
	if (!permitted || channelOff) return "Notifications are off, so no alerts will arrive.";
	const held = alerts[id];
	if (!held) return "Checking alerts…";
	if (!held.some(({ fireAt }) => fireAt > now)) return "No alerts are left to arrive.";
	return `Alerts stay set for liftoff at the time last listed: ${formatDayAndTime(anchor.time)}.`;
}

interface Props {
	/** What the schedule on screen holds. With none loaded, every follow is listed here. */
	launches: Launch[] | undefined;
	now: number;
}

/** Followed launches that the feed doesn't hold, which would otherwise have no bell to press. */
export function UnlistedReminders({ launches, now }: Props) {
	const reminders = useReminders();
	const listed = new Set(launches?.map(({ id }) => id));
	// One whose time has passed has flown, as far as anyone can tell. It stays followed in case it turns up again.
	const unlisted = reminders.followed.filter(
		({ id, anchor, moved }) => !listed.has(id) && (moved || !anchor || anchor.time > now),
	);
	if (!remindersSupported() || !unlisted.length) return null;

	return (
		<View style={styles.card}>
			<Text style={styles.heading} accessibilityRole="header">
				{launches ? "Reminders not in the schedule" : "Your reminders"}
			</Text>
			{unlisted.map((entry) => (
				<View key={entry.id} style={styles.row}>
					<Link href={{ pathname: "/launches/[id]", params: { id: entry.id } }} asChild>
						<Pressable accessibilityRole="button" style={styles.text}>
							<Text style={styles.title}>{entry.title}</Text>
							<Text style={styles.status}>{status(entry, reminders, now)}</Text>
						</Pressable>
					</Link>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={`Turn off reminders for ${entry.title}`}
						onPress={() => void turnOffReminder(entry.id)}
						hitSlop={12}
					>
						<Text style={styles.action}>Turn off</Text>
					</Pressable>
				</View>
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
