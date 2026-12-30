import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { BellButton } from "@/components/bell-button";
import { CountdownTimer } from "@/components/countdown";
import { FeedScreen } from "@/components/feed-screen";
import { OldLaunch } from "@/components/old-launch";
import { ReplaceOldReminder } from "@/components/old-reminders";
import { ReminderStatus } from "@/components/reminder-status";
import { ResultsLink } from "@/components/results-link";
import { ScheduleWarning } from "@/components/schedule-warning";
import { SpaceDevsLink } from "@/components/space-devs-link";
import { useNow } from "@/components/use-now";
import { WEB_URL } from "@/config";
import { formatDayAndTime, formatUtc } from "@/lib/format";
import {
	coarseDate,
	collectionTime,
	isLaunchId,
	isOver,
	isScheduleOutdated,
	launchSite,
	launchSubtitle,
	launchTitle,
	launchWindow,
	liftoffTime,
	statusLabel,
} from "@/lib/launches";
import { launchAnchor, type Followed } from "@/lib/reminders";
import { rocketImage } from "@/lib/rocket-image";
import { useReminders } from "@/reminders/store";
import { turnOffReminder } from "@/reminders/toggle";
import { colors } from "@/theme";

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
	return (
		<View style={styles.fact} accessible>
			<Text style={styles.label}>{label}</Text>
			<Text style={styles.value}>{value}</Text>
			{note && <Text style={styles.label}>{note}</Text>}
		</View>
	);
}

function Time({ label, time }: { label: string; time: number }) {
	return <Fact label={label} value={formatDayAndTime(time)} note={formatUtc(time)} />;
}

/** The confirmed time, or else as much of the date as is known, which is in UTC. */
function Liftoff({ launch }: { launch: Launch }) {
	const time = liftoffTime(launch);
	if (time !== undefined) return <Time label="Liftoff" time={time} />;
	const date = coarseDate(launch);
	return <Fact label="Liftoff" value={`${date}, time TBD`} note={date === "Date TBD" ? undefined : "Date in UTC"} />;
}

/** Equal bounds are one instant to launch in, not a span. */
function LaunchWindow({ launch }: { launch: Launch }) {
	const window = launchWindow(launch);
	if (!window) return null;
	if (window.start === window.end) return <Fact label="Launch window" value="Instantaneous" />;
	return (
		<>
			<Time label="Window opens" time={window.start} />
			<Time label="Window closes" time={window.end} />
		</>
	);
}

async function share(launch: Launch) {
	const title = launchTitle(launch);
	try {
		await Share.share({ title, message: `${title}: ${WEB_URL}/upcominglaunches#launch-${launch.id}` });
	} catch (error) {
		// Browsers without a share sheet reject. There is nothing for the person to fix.
		if (__DEV__) console.warn(error);
	}
}

function LaunchDetails({ launch, now, updatedAt }: { launch: Launch; now: number; updatedAt: string }) {
	const time = liftoffTime(launch);
	const site = launchSite(launch);
	const isOutdated = isScheduleOutdated(updatedAt, now);
	const over = isOver(launch, now);
	const isFollowed = useReminders().followed.some(({ id }) => id === launch.id);
	const updated = collectionTime(updatedAt);
	// Both belong to the attempt at the confirmed time, and say nothing about any other.
	const isScheduled = time !== undefined && !over;
	const description = launch.mission_description?.trim();

	return (
		<>
			<Image source={rocketImage(launch.vehicle)} style={styles.photo} contentFit="cover" />
			<View style={styles.heading}>
				<Text style={styles.title} accessibilityRole="header">
					{launchTitle(launch)}
				</Text>
				<Text style={styles.subtitle}>{launchSubtitle(launch)}</Text>
			</View>
			{over ? (
				<>
					<Text style={styles.passed}>
						The scheduled time has passed. Look for the outcome in the launch results.
					</Text>
					<ResultsLink />
				</>
			) : (
				time !== undefined && !isOutdated && <CountdownTimer until={time} now={now} />
			)}
			{(isFollowed || !over) && (
				<ReminderStatus
					id={launch.id}
					anchor={launchAnchor(launch)}
					now={now}
					isOnHold={statusLabel(launch) === "On hold"}
					isOutdated={isOutdated}
					control={<BellButton launch={launch} now={now} />}
				/>
			)}
			{!over && <ReplaceOldReminder launch={launch} />}
			<View style={styles.facts}>
				<Fact label="Status" value={statusLabel(launch)} />
				<Liftoff launch={launch} />
				<LaunchWindow launch={launch} />
				{isScheduled && typeof launch.probability === "number" && (
					<Fact label="Launch probability" value={`${Math.round(launch.probability)}%`} />
				)}
				{isScheduled && launch.weather_concerns && (
					<Fact label="Weather concerns" value={launch.weather_concerns} />
				)}
				{site && <Fact label="Launch site" value={site} />}
				{launch.orbit && launch.orbit !== "Unknown" && <Fact label="Orbit" value={launch.orbit} />}
			</View>
			{description && <Text style={styles.description}>{description}</Text>}
			<Pressable
				accessibilityRole="button"
				onPress={() => void share(launch)}
				style={({ pressed }) => [styles.share, pressed && styles.pressed]}
			>
				<Text style={styles.shareText}>Share launch</Text>
			</Pressable>
			<Text style={styles.footnote}>
				{updated !== undefined && `Updated ${formatDayAndTime(updated)}. `}
				<SpaceDevsLink />
			</Text>
		</>
	);
}

interface UnlistedProps {
	entry: Followed<string>;
	now: number;
	/** False when there's no schedule to look for the launch in. */
	isScheduleLoaded?: boolean;
}

/** A followed launch that there's nothing else to show for, so there's still a way to see and stop its alerts. */
function UnlistedLaunch({ entry, now, isScheduleLoaded = true }: UnlistedProps) {
	return (
		<>
			<Text style={styles.title} accessibilityRole="header">
				{entry.title}
			</Text>
			<Text style={styles.subtitle}>
				{isScheduleLoaded
					? "This launch isn’t in the current schedule, which only holds the next 25."
					: "This is your saved reminder. The launch’s details aren’t available right now."}
			</Text>
			<ReminderStatus
				id={entry.id}
				now={now}
				isListed={false}
				control={
					<Pressable accessibilityRole="button" onPress={() => void turnOffReminder(entry.id)} hitSlop={12}>
						<Text style={styles.turnOff}>Turn off</Text>
					</Pressable>
				}
			/>
			{entry.anchor && entry.anchor.time <= now && <ResultsLink />}
		</>
	);
}

/** A launch on the schedule, by its UUID. */
function ScheduledLaunch({ id, now }: { id: string; now: number }) {
	const state = useFeed(launchesFeed);
	const entry = useReminders().followed.find((candidate) => candidate.id === id);

	return (
		<FeedScreen
			feed={launchesFeed}
			state={state}
			subject="launch schedule"
			// With no schedule to show, a followed launch can still be seen and turned off.
			header={
				!state.data &&
				state.failed &&
				entry && <UnlistedLaunch entry={entry} now={now} isScheduleLoaded={false} />
			}
		>
			{({ updated_at, launches }) => {
				const launch = launches.find((candidate) => candidate.id === id);
				const warning = <ScheduleWarning updatedAt={updated_at} now={now} />;
				if (launch) {
					return (
						<>
							{warning}
							<LaunchDetails launch={launch} now={now} updatedAt={updated_at} />
						</>
					);
				}
				// An older copy of the schedule can't say that a launch was removed.
				if (state.isLoading) {
					return <ActivityIndicator accessibilityLabel="Loading the launch" color={colors.accent} />;
				}
				if (entry) {
					return (
						<>
							{warning}
							<UnlistedLaunch entry={entry} now={now} />
						</>
					);
				}
				return (
					<>
						{warning}
						<Text style={styles.subtitle}>
							{state.failed
								? "This launch isn’t in the last update."
								: "This launch is no longer on the schedule."}
						</Text>
						<ResultsLink />
					</>
				);
			}}
		</FeedScreen>
	);
}

export default function LaunchScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const now = useNow();

	return (
		<>
			<Stack.Screen options={{ title: "Launch" }} />
			{isLaunchId(id) ? <ScheduledLaunch id={id} now={now} /> : <OldLaunch id={id} now={now} />}
		</>
	);
}

const styles = StyleSheet.create({
	photo: { width: "100%", height: 240, borderRadius: 20 },
	heading: { gap: 4 },
	title: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700" },
	subtitle: { color: colors.muted, fontSize: 16, lineHeight: 22 },
	passed: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	facts: {
		padding: 16,
		gap: 16,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	fact: { gap: 2 },
	label: { color: colors.muted, fontSize: 14 },
	value: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "500" },
	description: { color: colors.secondary, fontSize: 16, lineHeight: 24 },
	share: {
		alignItems: "center",
		paddingVertical: 14,
		borderRadius: 14,
		borderCurve: "continuous",
		backgroundColor: colors.accent,
	},
	pressed: { opacity: 0.8 },
	shareText: { color: colors.background, fontSize: 16, fontWeight: "600" },
	turnOff: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	footnote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
});
