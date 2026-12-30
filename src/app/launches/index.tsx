import { Image } from "expo-image";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { BellButton, useBell } from "@/components/bell-button";
import { CountdownTimer } from "@/components/countdown";
import { FeedScreen } from "@/components/feed-screen";
import { OldReminders } from "@/components/old-reminders";
import { ResultsLink } from "@/components/results-link";
import { ScheduleWarning } from "@/components/schedule-warning";
import { SpaceDevsLink } from "@/components/space-devs-link";
import { UnlistedReminders } from "@/components/unlisted-reminders";
import { useNow } from "@/components/use-now";
import { formatDayAndTime, launchDay, launchTime, launchWhen } from "@/lib/format";
import {
	collectionTime,
	isOver,
	isScheduleOutdated,
	launchSubtitle,
	launchTitle,
	liftoffTime,
	nextLaunch,
	scheduledLaunches,
	statusLabel,
} from "@/lib/launches";
import { rocketImage } from "@/lib/rocket-image";
import { colors } from "@/theme";

function NextLaunch({ launch, now, isOutdated }: { launch: Launch; now: number; isOutdated: boolean }) {
	const time = liftoffTime(launch);
	return (
		<View>
			<Link href={{ pathname: "/launches/[id]", params: { id: launch.id } }} asChild>
				<Pressable accessibilityRole="button" style={styles.card}>
					<Image source={rocketImage(launch.vehicle)} style={styles.photo} contentFit="cover" />
					<View style={styles.cardBody}>
						<View style={styles.heading}>
							<Text style={styles.eyebrow}>Next launch</Text>
							<Text style={styles.title}>{launchTitle(launch)}</Text>
							<Text style={styles.subtitle}>{launchSubtitle(launch)}</Text>
						</View>
						{time !== undefined && !isOutdated && <CountdownTimer until={time} now={now} />}
						<View style={styles.heading}>
							<Text style={styles.when}>{launchWhen(launch)}</Text>
							<Text style={styles.subtitle}>{statusLabel(launch)}</Text>
						</View>
					</View>
				</Pressable>
			</Link>
			<BellButton launch={launch} now={now} style={styles.cardBell} />
		</View>
	);
}

function LaunchRow({ launch, now }: { launch: Launch; now: number }) {
	const { isShown: hasBell } = useBell(launch, now);
	return (
		<View style={styles.rowFrame}>
			<Link href={{ pathname: "/launches/[id]", params: { id: launch.id } }} asChild>
				{/* Flattened, as a link's child can't take a list of styles. */}
				<Pressable
					accessibilityRole="button"
					style={StyleSheet.flatten([styles.row, !hasBell && styles.rowWithoutBell])}
				>
					<Image source={rocketImage(launch.vehicle)} style={styles.thumbnail} contentFit="cover" />
					<View style={styles.rowText}>
						<Text style={styles.rowTitle} numberOfLines={2}>
							{launchTitle(launch)}
						</Text>
						<Text style={styles.rowSubtitle} numberOfLines={1}>
							{launchSubtitle(launch)}
						</Text>
						{liftoffTime(launch) === undefined && (
							<Text style={styles.rowStatus}>{statusLabel(launch)}</Text>
						)}
					</View>
					<View style={styles.rowDate}>
						<Text style={styles.rowDay}>{launchDay(launch)}</Text>
						<Text style={[styles.rowSubtitle, styles.rowTimeText]}>
							{isOver(launch, now) ? "Time passed" : launchTime(launch)}
						</Text>
					</View>
				</Pressable>
			</Link>
			<BellButton launch={launch} now={now} style={styles.rowBell} />
		</View>
	);
}

export default function LaunchesScreen() {
	const state = useFeed(launchesFeed);
	const now = useNow();

	return (
		<FeedScreen
			feed={launchesFeed}
			state={state}
			subject="launch schedule"
			// Saved reminders can be seen and turned off whether or not the schedule loads.
			header={
				<>
					<OldReminders now={now} />
					{!state.data && state.failed && <UnlistedReminders launches={undefined} now={now} />}
				</>
			}
		>
			{({ updated_at, launches }) => {
				const shown = scheduledLaunches(launches);
				const next = nextLaunch(launches, now);
				const rest = shown.filter((launch) => launch !== next);
				const updated = collectionTime(updated_at);
				return (
					<>
						<ScheduleWarning updatedAt={updated_at} now={now} />
						{!launches.length && <Text style={styles.subtitle}>No launches are scheduled right now.</Text>}
						{next && (
							<NextLaunch launch={next} now={now} isOutdated={isScheduleOutdated(updated_at, now)} />
						)}
						{rest.length > 0 && (
							<View style={styles.list}>
								{rest.map((launch, index) => (
									<View key={launch.id} style={index > 0 && styles.divider}>
										<LaunchRow launch={launch} now={now} />
									</View>
								))}
							</View>
						)}
						<UnlistedReminders launches={launches} now={now} />
						<ResultsLink />
						<Text style={styles.footnote}>
							{updated !== undefined && `Updated ${formatDayAndTime(updated)}. `}
							Exact times are in your time zone, and dates without one are in UTC. Schedules change often.{" "}
							<SpaceDevsLink />
						</Text>
					</>
				);
			}}
		</FeedScreen>
	);
}

const surface = {
	borderRadius: 20,
	borderCurve: "continuous",
	borderWidth: StyleSheet.hairlineWidth,
	borderColor: colors.border,
	backgroundColor: colors.surface,
	overflow: "hidden",
} as const;

const styles = StyleSheet.create({
	card: surface,
	photo: { width: "100%", height: 200 },
	cardBody: { padding: 16, gap: 16 },
	heading: { gap: 4 },
	eyebrow: { color: colors.accent, fontSize: 14, fontWeight: "600" },
	title: { color: colors.text, fontSize: 26, lineHeight: 32, fontWeight: "700" },
	subtitle: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	when: { color: colors.secondary, fontSize: 16, fontWeight: "500" },
	list: surface,
	divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
	// Over the photo, so it needs its own backing to stay legible.
	cardBell: { position: "absolute", top: 12, right: 12, backgroundColor: "rgba(6, 9, 15, 0.75)" },
	rowFrame: { flexDirection: "row", alignItems: "center" },
	// The bell's own margin around its icon spaces it from the date.
	row: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, padding: 12, paddingRight: 0 },
	rowWithoutBell: { paddingRight: 12 },
	rowBell: { marginRight: 2 },
	thumbnail: { width: 52, height: 52, borderRadius: 10 },
	rowText: { flex: 1, gap: 2 },
	rowTitle: { color: colors.text, fontSize: 16, fontWeight: "600" },
	rowSubtitle: { color: colors.muted, fontSize: 14 },
	rowDate: { alignItems: "flex-end", gap: 2, maxWidth: 104 },
	rowTimeText: { textAlign: "right" },
	rowDay: { color: colors.secondary, fontSize: 14, fontWeight: "500", textAlign: "right" },
	footnote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
	rowStatus: { color: colors.warning, fontSize: 14 },
});
