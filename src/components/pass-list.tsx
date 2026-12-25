import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import type { IssState } from "@/iss/store";
import { formatDayAndTime } from "@/lib/format";
import {
	compass,
	formatDuration,
	formatLocalTime,
	isOlderTrajectory,
	nasaSightings,
	olderTrajectoryWarning,
} from "@/lib/iss/feed";
import { minimumElevation, twilightElevation, type PassPoint, type VisiblePass } from "@/lib/iss/passes";
import { colors } from "@/theme";

const direction = ({ azimuth, elevation }: PassPoint) => `${compass(azimuth)} at ${Math.round(elevation)}°`;

function Pass({ pass, isUnderWay }: { pass: VisiblePass; isUnderWay: boolean }) {
	const router = useRouter();
	const { start, peak, end, limitedByCoverage } = pass;
	return (
		<View style={styles.card}>
			{/* Read as one by screen readers. The button stays outside, so that it can be reached on its own. */}
			<View accessible style={styles.details}>
				<Text style={styles.title}>{formatLocalTime(start.time)}</Text>
				<View style={styles.summary}>
					<Text style={styles.duration}>{formatDuration(end.time - start.time)}</Text>
					{isUnderWay && <Text style={styles.live}>In progress</Text>}
				</View>
				{[
					["Appears", start],
					["Peak", peak],
					["Disappears", end],
				].map(([label, point]) => (
					<View key={label as string} style={styles.point}>
						<Text style={styles.text}>{label as string}</Text>
						<Text style={styles.value}>{direction(point as PassPoint)}</Text>
					</View>
				))}
				{limitedByCoverage && (
					<Text style={styles.warning}>Part of the pass falls outside trajectory coverage.</Text>
				)}
			</View>
			<Pressable
				accessibilityRole="button"
				onPress={() => router.push({ pathname: "/iss/guide", params: { start: Math.round(start.time) } })}
				style={({ pressed }) => [styles.guide, pressed && styles.pressed]}
			>
				<Text style={styles.guideText}>Point me there</Text>
			</Pressable>
		</View>
	);
}

/** The passes for the saved place, or why there are none to show. */
export function PassList({ state, now }: { state: IssState; now: number }) {
	const { place, forecast, isCalculating, failed, unreadable } = state;
	if (unreadable) {
		return <Text style={styles.warning}>Couldn’t read your saved place. Close the app and open it again.</Text>;
	}
	if (!place) return null;
	if (!forecast) {
		if (failed) return <Text style={styles.warning}>Couldn’t calculate the passes. Pull down to try again.</Text>;
		return (
			<View style={styles.loading}>
				<ActivityIndicator accessibilityLabel="Calculating passes" color={colors.accent} />
				<Text style={styles.text}>Calculating passes…</Text>
			</View>
		);
	}

	const { generatedAt, validUntil } = forecast.trajectory;
	const upcoming = forecast.passes.filter(({ end }) => end.time > now);
	const isCovered = validUntil > now;
	return (
		<>
			<Text style={styles.heading} accessibilityRole="header">
				Visible passes
			</Text>
			{isCovered && isOlderTrajectory(generatedAt, now) && (
				<Text style={styles.warning}>{olderTrajectoryWarning(generatedAt, now)}</Text>
			)}
			{isCalculating && <Text style={styles.text}>Updating the passes…</Text>}
			{failed && (
				<Text style={styles.warning}>Couldn’t update the passes. These are the last ones calculated.</Text>
			)}
			{!isCovered ? (
				<Text style={styles.warning}>
					The last NASA trajectory doesn’t reach the current time, so no passes can be predicted. Pull down to
					check for a newer one.
				</Text>
			) : (
				<>
					{!upcoming.length && (
						<Text style={styles.text}>No visible passes through {formatDayAndTime(validUntil)}.</Text>
					)}
					{upcoming.map((pass) => (
						<Pass key={pass.start.time} pass={pass} isUnderWay={pass.start.time <= now} />
					))}
					<Text style={styles.footnote}>The trajectory reaches {formatDayAndTime(validUntil)}.</Text>
				</>
			)}
			<Text style={styles.footnote}>
				A pass is listed while the station is sunlit, at least {minimumElevation}° above the horizon, with the
				Sun at least {Math.abs(twilightElevation)}° below your horizon. Weather and obstructions can still hide
				it. Times are in your time zone.{" "}
				<Text
					accessibilityRole="link"
					style={styles.link}
					onPress={() => void WebBrowser.openBrowserAsync(nasaSightings)}
				>
					NASA Spot the Station
				</Text>
			</Text>
		</>
	);
}

const styles = StyleSheet.create({
	card: {
		padding: 16,
		gap: 10,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	details: { gap: 6 },
	guide: {
		minHeight: 44,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: 12,
		borderCurve: "continuous",
		backgroundColor: "rgba(83, 234, 253, 0.12)",
	},
	guideText: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	pressed: { opacity: 0.6 },
	loading: { gap: 8, alignItems: "center", marginTop: 24 },
	heading: { color: colors.text, fontSize: 22, fontWeight: "700" },
	title: { color: colors.text, fontSize: 17, fontWeight: "600" },
	summary: { flexDirection: "row", gap: 12, marginBottom: 4 },
	duration: { color: colors.secondary, fontSize: 15 },
	live: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	point: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	value: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "500" },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	footnote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
	link: { color: colors.accent },
});
