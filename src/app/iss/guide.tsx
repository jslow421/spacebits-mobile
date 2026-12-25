import { useIsFocused, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { issFeed } from "@/api/feeds";
import { Pointer } from "@/components/pointer";
import { useAppActive } from "@/components/use-app-active";
import { useNow } from "@/components/use-now";
import { useScreenAwake } from "@/components/use-screen-awake";
import { useIssState } from "@/iss/store";
import {
	compass,
	formatLocalTime,
	isOlderTrajectory,
	minute,
	olderTrajectoryWarning,
	timeSegments,
} from "@/lib/iss/feed";
import {
	declinationAt,
	findPass,
	formatWait,
	headingNext,
	lookAt,
	phaseOf,
	targetOf,
	zenithElevation,
} from "@/lib/iss/pointing";
import { colors } from "@/theme";

/** No pass lasts this long, so one that isn't listed and began before then is over. */
const longestPass = 15 * minute;
/** The screen stays awake from this long before a pass. Longer would drain the battery for nothing. */
const awakeBefore = 10 * minute;

const standInNotes = {
	peak: "The station’s live position isn’t available, so this is approximate: it points at where the pass peaks.",
	end: "The station’s live position isn’t available, so this is approximate: it points at where the pass ends.",
};

function Loading({ label }: { label: string }) {
	return (
		<View style={styles.loading}>
			<ActivityIndicator accessibilityLabel={label} color={colors.accent} />
			<Text style={styles.text}>{label}…</Text>
		</View>
	);
}

/** Leads the way to one pass of the station, from before it appears until it has gone. */
export default function GuideScreen() {
	const start = Number(useLocalSearchParams<{ start: string }>().start);
	const { isLoaded, unreadable, place, forecast, failed } = useIssState();
	const feed = useFeed(issFeed);
	const now = useNow();
	const isFocused = useIsFocused();
	const isActive = useAppActive();

	const pass = forecast && findPass(forecast.passes, start);
	const phase = pass && phaseOf(pass, now);
	const isGuiding = phase === "before" || phase === "during";
	const isOn = isGuiding && isFocused && isActive;
	useScreenAwake(isOn && pass !== undefined && pass.start.time - now <= awakeBefore);

	const segments = useMemo(() => (feed.data ? timeSegments(feed.data) : []), [feed.data]);

	function content() {
		if (unreadable) {
			return <Text style={styles.warning}>Couldn’t read your saved place. Close the app and open it again.</Text>;
		}
		if (!isLoaded) return <Loading label="Loading the pass" />;
		if (!place) {
			return <Text style={styles.text}>Set your viewing place on the ISS passes screen to use the guide.</Text>;
		}
		if (!forecast) {
			if (!failed && (feed.data || !feed.failed)) return <Loading label="Calculating passes" />;
			return (
				<>
					<Text style={styles.warning}>
						{failed ? "Couldn’t calculate the passes." : "The ISS trajectory is unavailable right now."}
					</Text>
					<Pressable accessibilityRole="button" onPress={() => void issFeed.refresh()} hitSlop={12}>
						<Text style={styles.action}>Try again</Text>
					</Pressable>
				</>
			);
		}
		if (!pass) {
			return (
				<Text style={styles.text}>
					{start < now - longestPass
						? "That pass is over."
						: "This pass is no longer listed. The prediction may have changed, so check the ISS passes screen."}
				</Text>
			);
		}
		if (phase === "after") {
			return (
				<>
					<Text style={styles.status}>This pass is over</Text>
					<Text style={styles.text}>It was on {formatLocalTime(pass.start.time)}.</Text>
				</>
			);
		}

		const live = phase === "during" ? lookAt(segments, forecast.place, now) : undefined;
		const target = targetOf(pass, now, live);
		return (
			<>
				<View style={styles.heading}>
					<Text style={styles.status} accessibilityRole="header">
						{phase === "before"
							? `Appears in ${formatWait(pass.start.time, now)}`
							: `Visible now, for another ${formatWait(pass.end.time, now)}`}
					</Text>
					<Text style={styles.text}>{formatLocalTime(pass.start.time)}</Text>
				</View>
				{isOlderTrajectory(forecast.trajectory.generatedAt, now) && (
					<Text style={styles.warning}>{olderTrajectoryWarning(forecast.trajectory.generatedAt, now)}</Text>
				)}
				{target.standIn && <Text style={styles.warning}>{standInNotes[target.standIn]}</Text>}
				<Pointer isOn={isOn} target={target} declination={declinationAt(forecast.place, pass.start.time)} />
				<View style={styles.card}>
					<Text style={styles.title} accessibilityRole="header">
						{phase === "before" ? "Where it appears" : "Where to look"}
					</Text>
					<Text style={styles.direction}>
						Face {compass(target.azimuth)}, {Math.round(target.azimuth) % 360}°
					</Text>
					<Text style={styles.direction}>
						Look {Math.round(target.elevation)}° above the horizon
						{target.elevation > zenithElevation && ", almost straight up"}
					</Text>
					<Text style={styles.text}>A fist at arm’s length is about 10°.</Text>
					<Text style={styles.next}>{headingNext(pass, now)}</Text>
				</View>
			</>
		);
	}

	return (
		<ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
			{content()}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
	loading: { gap: 8, alignItems: "center", marginTop: 48 },
	heading: { gap: 2 },
	card: {
		padding: 16,
		gap: 6,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	status: { color: colors.text, fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
	title: { color: colors.accent, fontSize: 14, fontWeight: "600" },
	direction: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: "600" },
	next: { color: colors.secondary, fontSize: 15, lineHeight: 21, marginTop: 4 },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	action: { color: colors.accent, fontSize: 15, fontWeight: "600" },
});
