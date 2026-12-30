import { Link, Redirect } from "expo-router";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { launchesFeed, legacyLaunchesFeed } from "@/api/feeds";
import { launchWhen } from "@/lib/format";
import { isOver, launchSubtitle, launchTitle, scheduledLaunches } from "@/lib/launches";
import type { Followed } from "@/lib/reminders";
import { remindersSupported } from "@/reminders/notifications";
import { useReminders } from "@/reminders/store";
import { openSettings, replaceOldReminder } from "@/reminders/toggle";
import { colors } from "@/theme";

import { FeedScreen } from "./feed-screen";
import { oldReminderStatus, TurnOff } from "./old-reminders";
import { RefreshScreen } from "./refresh-screen";
import { ResultsLink } from "./results-link";
import { ScheduleWarning } from "./schedule-warning";
import { SpaceDevsLink } from "./space-devs-link";

interface OldReminderProps {
	entry: Followed<number>;
	now: number;
	/** Called as the reminder is about to be moved to a launch, or turned off. */
	onReplace: (launchId: string) => void;
	onTurnOff: () => void;
}

/** A saved reminder from the old schedule, and the launches on the new one that it can be moved to. */
function OldReminder({ entry, now, onReplace, onTurnOff }: OldReminderProps) {
	const reminders = useReminders();
	const state = useFeed(launchesFeed);
	useFeed(legacyLaunchesFeed);

	return (
		<FeedScreen
			feed={launchesFeed}
			state={state}
			subject="launch schedule"
			header={
				<>
					<Text style={styles.title} accessibilityRole="header">
						{entry.title}
					</Text>
					<Text style={styles.text}>This reminder was saved from the old launch schedule.</Text>
					<View style={styles.card}>
						<Text style={styles.text}>{oldReminderStatus(entry, reminders, now)}</Text>
						{remindersSupported() && (!reminders.permitted || reminders.channelOff) && (
							<Pressable accessibilityRole="button" onPress={openSettings} hitSlop={8}>
								<Text style={styles.action}>Open Settings</Text>
							</Pressable>
						)}
						<TurnOff entry={entry} onPress={onTurnOff} />
					</View>
				</>
			}
		>
			{({ updated_at, launches }) => (
				<>
					<ScheduleWarning updatedAt={updated_at} now={now} />
					<Text style={styles.heading} accessibilityRole="header">
						The same launch on the new schedule
					</Text>
					<Text style={styles.text}>Only replace it with a launch you know is the same one.</Text>
					{scheduledLaunches(launches)
						.filter((launch) => !isOver(launch, now))
						.map((launch) => (
							<View key={launch.id} style={styles.card}>
								<Text style={styles.name}>{launchTitle(launch)}</Text>
								<Text style={styles.text}>{launchSubtitle(launch)}</Text>
								<Text style={styles.text}>{launchWhen(launch)}</Text>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel={`Replace with ${launchTitle(launch)}`}
									onPress={() => replaceOldReminder(entry, launch, () => onReplace(launch.id))}
									hitSlop={8}
								>
									<Text style={styles.action}>Replace with this</Text>
								</Pressable>
							</View>
						))}
					<Text style={styles.footnote}>
						<SpaceDevsLink />
					</Text>
				</>
			)}
		</FeedScreen>
	);
}

/** What's left of a numeric link's screen when there's no saved reminder to show. */
function NoReminder({ title, children }: { title: string; children: ReactNode }) {
	return (
		<RefreshScreen onRefresh={() => launchesFeed.refresh()}>
			<Text style={styles.title} accessibilityRole="header">
				{title}
			</Text>
			<Text style={styles.text}>{children}</Text>
			<Link href="/launches" asChild>
				<Pressable accessibilityRole="button" hitSlop={8}>
					<Text style={styles.action}>Upcoming launches</Text>
				</Pressable>
			</Link>
			<ResultsLink />
		</RefreshScreen>
	);
}

/**
 * What a numeric link opens: the saved reminder if there is one, and otherwise word that the link is from the
 * old schedule and no longer leads anywhere. A reminder moved or turned off from here says so instead.
 */
export function OldLaunch({ id, now }: { id: string; now: number }) {
	const { legacy, isLoaded, isUnreadable } = useReminders();
	const [done, setDone] = useState<{ replacedBy?: string; turnedOff?: string }>({});
	const entry = legacy.find((candidate) => String(candidate.id) === id);
	if (entry) {
		return (
			<OldReminder
				entry={entry}
				now={now}
				onReplace={(launchId) => setDone({ replacedBy: launchId })}
				onTurnOff={() => setDone({ turnedOff: entry.title })}
			/>
		);
	}
	if (done.replacedBy) return <Redirect href={{ pathname: "/launches/[id]", params: { id: done.replacedBy } }} />;
	if (done.turnedOff) {
		return <NoReminder title="Reminder turned off">Alerts for “{done.turnedOff}” are off.</NoReminder>;
	}

	if (remindersSupported() && !isLoaded && !isUnreadable) {
		return (
			<ActivityIndicator accessibilityLabel="Loading the launch" color={colors.accent} style={styles.loading} />
		);
	}
	return (
		<NoReminder title="This link has expired">
			It doesn’t lead to a launch on the current schedule. Look for it in the list of launches or the results.
		</NoReminder>
	);
}

const styles = StyleSheet.create({
	loading: { marginTop: 64 },
	title: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700" },
	heading: { color: colors.text, fontSize: 20, fontWeight: "700" },
	name: { color: colors.text, fontSize: 16, fontWeight: "600" },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	card: {
		padding: 16,
		gap: 8,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	action: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	footnote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
});
