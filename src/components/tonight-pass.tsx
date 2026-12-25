import { Link } from "expo-router";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { issFeed } from "@/api/feeds";
import { refetchAfter, useIssState, type IssState } from "@/iss/store";
import { formatDayAndTime } from "@/lib/format";
import { compass, formatAge, formatDuration, formatLocalTime, isOlderTrajectory } from "@/lib/iss/feed";
import type { VisiblePass } from "@/lib/iss/passes";
import type { Night } from "@/lib/night";
import { colors } from "@/theme";

import { FeedContent } from "./feed-screen";
import { howToRefresh, TonightSection, tonightStyles } from "./tonight-section";

/** Names the day of a pass, going by the clock of the person reading it. */
function when(start: number, now: number, night: Night): string {
	// Passes need a dark sky, so anything from midday on the night's first day is that evening's.
	const midday = new Date(night.start).setHours(12, 0, 0, 0);
	if (start >= midday && start < night.end) return "Tonight";
	// Rounded, because a day that changes the clocks isn't 24 hours long.
	const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
	const days = Math.round((midnight(start) - midnight(now)) / (24 * 60 * 60_000));
	const part = new Date(start).getHours() < 12 ? "morning" : "evening";
	if (days === 0) return `This ${part}`;
	if (days === 1) return `Tomorrow ${part}`;
	return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(start);
}

/** To the second, like the pass's start above it. */
const clockTime = (time: number) =>
	new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(time);

function NextPass({ pass, now, night }: { pass: VisiblePass; now: number; night: Night }) {
	const { start, peak, end, limitedByCoverage } = pass;
	const isUnderWay = start.time <= now;
	return (
		<View style={tonightStyles.card} accessible>
			{start.time >= night.end && <Text style={tonightStyles.text}>No visible pass is left tonight.</Text>}
			<Text style={tonightStyles.eyebrow}>{isUnderWay ? "Happening now" : when(start.time, now, night)}</Text>
			<Text style={tonightStyles.title}>{formatLocalTime(start.time)}</Text>
			<Text style={tonightStyles.value}>
				{isUnderWay
					? `It appeared in the ${compass(start.azimuth)} and disappears in the ${compass(end.azimuth)} at ${clockTime(end.time)}.`
					: `Look ${compass(start.azimuth)} first. It peaks ${Math.round(peak.elevation)}° up and disappears in the ${compass(end.azimuth)}.`}
			</Text>
			<Text style={tonightStyles.text}>Visible for {formatDuration(end.time - start.time)}</Text>
			{limitedByCoverage && (
				<Text style={tonightStyles.warning}>Part of the pass falls outside trajectory coverage.</Text>
			)}
		</View>
	);
}

/** The next of the passes that the ISS tab lists, or why there is none to show. */
function PassSummary({ state, now, night }: { state: IssState; now: number; night: Night }) {
	const { forecast, isCalculating, failed } = state;
	if (!forecast) {
		if (failed) {
			return (
				<Text style={tonightStyles.warning}>Couldn’t calculate the passes. {howToRefresh()} to try again.</Text>
			);
		}
		return (
			<View style={styles.calculating}>
				<ActivityIndicator accessibilityLabel="Calculating passes" color={colors.accent} />
				<Text style={tonightStyles.text}>Calculating passes…</Text>
			</View>
		);
	}

	const { generatedAt, validUntil } = forecast.trajectory;
	const next = forecast.passes.find(({ end }) => end.time > now);
	const isCovered = validUntil > now;
	return (
		<>
			{!isCovered ? (
				<Text style={tonightStyles.warning}>
					The last NASA trajectory doesn’t reach the current time, so no passes can be predicted.{" "}
					{howToRefresh()} to check for a newer one.
				</Text>
			) : next ? (
				<NextPass pass={next} now={now} night={night} />
			) : (
				<Text style={tonightStyles.text}>No visible passes through {formatDayAndTime(validUntil)}.</Text>
			)}
			{isCovered && isOlderTrajectory(generatedAt, now) && (
				<Text style={tonightStyles.warning}>
					Older NASA trajectory, {formatAge(now - generatedAt)}. Times and directions may have changed.
				</Text>
			)}
			{isCalculating && <Text style={tonightStyles.text}>Updating the passes…</Text>}
			{failed && (
				<Text style={tonightStyles.warning}>
					Couldn’t update the passes. These are from the last calculation.
				</Text>
			)}
		</>
	);
}

/** Only rendered with a saved place, so that nobody else downloads the trajectory. */
function SavedPlacePass({ now, night }: { now: number; night: Night }) {
	const passes = useIssState();
	const { forecast, failed } = passes;
	// This screen opens with the app, so the large trajectory is only fetched again once the last one has aged.
	const isDue = !forecast || now - forecast.loadedAt > refetchAfter || forecast.trajectory.validUntil <= now;
	const feed = useFeed(issFeed, { enabled: isDue });
	const hasSomething = forecast || failed || feed.data;

	return (
		<FeedContent
			feed={issFeed}
			state={{ ...feed, data: hasSomething ? passes : undefined }}
			subject="ISS trajectory"
			compact
		>
			{(state) => <PassSummary state={state} now={now} night={night} />}
		</FeedContent>
	);
}

export function TonightPass({ now, night }: { now: number; night: Night }) {
	const { isLoaded, unreadable, place } = useIssState();

	function content() {
		if (unreadable) {
			return (
				<Text style={tonightStyles.warning}>
					Couldn’t read your saved place. Close the app and open it again.
				</Text>
			);
		}
		if (!isLoaded) return <ActivityIndicator accessibilityLabel="Reading your saved place" color={colors.accent} />;
		if (place) return <SavedPlacePass now={now} night={night} />;
		return (
			<View style={tonightStyles.card}>
				<Text style={tonightStyles.value}>
					Choose a viewing place to see when the space station passes over you.
				</Text>
				<Link href="/iss" asChild>
					<Pressable accessibilityRole="button" hitSlop={12}>
						<Text style={styles.action}>Set a viewing place</Text>
					</Pressable>
				</Link>
			</View>
		);
	}

	return (
		<TonightSection title="Next ISS pass" more={place && { label: "All passes", href: "/iss" }}>
			{content()}
		</TonightSection>
	);
}

const styles = StyleSheet.create({
	calculating: { flexDirection: "row", alignItems: "center", gap: 8 },
	action: { color: colors.accent, fontSize: 15, fontWeight: "600", marginTop: 6 },
});
