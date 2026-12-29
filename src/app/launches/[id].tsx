import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { BellButton } from "@/components/bell-button";
import { CountdownTimer } from "@/components/countdown";
import { FeedScreen } from "@/components/feed-screen";
import { ReminderStatus } from "@/components/reminder-status";
import { ResultsLink } from "@/components/results-link";
import { ScheduleWarning } from "@/components/schedule-warning";
import { useNow } from "@/components/use-now";
import { WEB_URL } from "@/config";
import { formatDayAndTime, formatUtc } from "@/lib/format";
import {
	hasPassed,
	isScheduleOutdated,
	launchDescriptions,
	launchSite,
	launchSubtitle,
	launchTitle,
	parseTime,
	windowOpening,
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

function Time({ label, value }: { label: string; value: string | null }) {
	const time = parseTime(value);
	return time === undefined ? null : <Fact label={label} value={formatDayAndTime(time)} note={formatUtc(time)} />;
}

function weather(launch: Launch): string | undefined {
	// Without a condition the feed still sends a temperature of 0, which isn't a forecast.
	if (!launch.weather_condition) return undefined;
	return [
		launch.weather_condition,
		launch.weather_temp !== null && `${Math.round(launch.weather_temp)}°F`,
		launch.weather_wind_mph !== null && `wind ${Math.round(launch.weather_wind_mph)} mph`,
	]
		.filter(Boolean)
		.join(", ");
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

function LaunchDetails({ launch, now, isOutdated }: { launch: Launch; now: number; isOutdated: boolean }) {
	const time = parseTime(launch.t0);
	const opens = windowOpening(launch);
	const site = launchSite(launch);
	const forecast = weather(launch);
	const isFollowed = useReminders().followed.some(({ id }) => id === launch.id);
	// A window that opens and closes at liftoff would only repeat it.
	const isInstant = time !== undefined && parseTime(launch.win_open) === time && parseTime(launch.win_close) === time;

	return (
		<>
			<Image source={rocketImage(launch.vehicle?.name)} style={styles.photo} contentFit="cover" />
			<View style={styles.heading}>
				<Text style={styles.title} accessibilityRole="header">
					{launchTitle(launch)}
				</Text>
				<Text style={styles.subtitle}>{launchSubtitle(launch)}</Text>
			</View>
			{hasPassed(launch, now) ? (
				<>
					<Text style={styles.passed}>
						The scheduled time has passed. Look for the outcome in the launch results.
					</Text>
					<ResultsLink />
				</>
			) : (
				<>
					{time !== undefined && <CountdownTimer until={time} now={now} />}
					{opens !== undefined && opens > now && <CountdownTimer until={opens} now={now} target="window" />}
				</>
			)}
			{(isFollowed || !hasPassed(launch, now)) && (
				<ReminderStatus
					id={launch.id}
					anchor={launchAnchor(launch)}
					now={now}
					isOutdated={isOutdated}
					control={<BellButton launch={launch} now={now} />}
				/>
			)}
			<View style={styles.facts}>
				{time === undefined && <Fact label="Liftoff" value={`${launch.date_str || "Date TBD"}, time TBD`} />}
				<Time label="Liftoff" value={launch.t0} />
				{!isInstant && (
					<>
						<Time label="Window opens" value={launch.win_open} />
						<Time label="Window closes" value={launch.win_close} />
					</>
				)}
				{site && <Fact label="Launch site" value={site} />}
				{forecast && <Fact label="Weather at the pad" value={forecast} />}
			</View>
			{launchDescriptions(launch).map((text) => (
				<Text key={text} style={styles.description}>
					{text}
				</Text>
			))}
			<Pressable
				accessibilityRole="button"
				onPress={() => void share(launch)}
				style={({ pressed }) => [styles.share, pressed && styles.pressed]}
			>
				<Text style={styles.shareText}>Share launch</Text>
			</Pressable>
		</>
	);
}

/** A followed launch that the feed no longer holds, so there's still a way to see and stop its alerts. */
function UnlistedLaunch({ entry, now }: { entry: Followed; now: number }) {
	return (
		<>
			<Text style={styles.title} accessibilityRole="header">
				{entry.title}
			</Text>
			<Text style={styles.subtitle}>
				This launch isn’t in the current schedule, which only holds the next few.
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

export default function LaunchScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const state = useFeed(launchesFeed);
	const now = useNow();
	const entry = useReminders().followed.find((candidate) => String(candidate.id) === id);

	return (
		<>
			<Stack.Screen options={{ title: "Launch" }} />
			<FeedScreen feed={launchesFeed} state={state} subject="launch schedule">
				{({ collected_at, launches: { result: launches } }) => {
					const launch = launches.find((candidate) => String(candidate.id) === id);
					const warning = <ScheduleWarning collectedAt={collected_at} now={now} />;
					if (launch) {
						return (
							<>
								{warning}
								<LaunchDetails
									launch={launch}
									now={now}
									isOutdated={isScheduleOutdated(collected_at, now)}
								/>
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
});
