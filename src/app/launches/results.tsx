import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { launchResultsFeed } from "@/api/feeds";
import type { LaunchResult } from "@/api/models";
import { FeedScreen } from "@/components/feed-screen";
import { useNow } from "@/components/use-now";
import { formatDate, formatDayAndTime } from "@/lib/format";
import { isOutdated, launchOutcome, resultSite, resultSubtitle, resultTitle } from "@/lib/launch-results";
import { parseTime } from "@/lib/launches";
import { colors } from "@/theme";

function Detail({ label, value }: { label: string; value: string }) {
	return (
		<View style={styles.detail} accessible>
			<Text style={styles.label}>{label}</Text>
			<Text style={styles.value}>{value}</Text>
		</View>
	);
}

function ResultRow({ result }: { result: LaunchResult }) {
	const [isOpen, setIsOpen] = useState(false);
	const time = parseTime(result.launched_at);
	const outcome = launchOutcome(result.outcome);
	const subtitle = resultSubtitle(result);
	const site = resultSite(result);
	const description = result.mission_description?.trim();
	const hasDetails = Boolean(result.orbit || site || description);

	const summary = (
		<>
			<Text style={styles.title}>{resultTitle(result)}</Text>
			{subtitle !== "" && <Text style={styles.subtitle}>{subtitle}</Text>}
			<Text style={styles.date}>{time === undefined ? "Date unknown" : formatDate(time)}</Text>
			<Text style={[styles.outcome, tones[outcome.tone]]}>{outcome.label}</Text>
			{result.failure_reason && <Text style={styles.reason}>Reason: {result.failure_reason}</Text>}
		</>
	);

	if (!hasDetails) {
		return (
			<View style={styles.summary} accessible>
				{summary}
			</View>
		);
	}

	return (
		<>
			<Pressable
				accessibilityRole="button"
				aria-expanded={isOpen}
				onPress={() => setIsOpen(!isOpen)}
				style={({ pressed }) => [styles.summary, pressed && styles.pressed]}
			>
				{summary}
				<Text style={styles.toggle}>{isOpen ? "Hide details" : "Show details"}</Text>
			</Pressable>
			{isOpen && (
				<View style={styles.details}>
					{result.orbit && <Detail label="Orbit" value={result.orbit} />}
					{site !== "" && <Detail label="Launch site" value={site} />}
					{description && <Detail label="Mission" value={description} />}
				</View>
			)}
		</>
	);
}

export default function ResultsScreen() {
	const state = useFeed(launchResultsFeed);
	const now = useNow();

	return (
		<FeedScreen
			feed={launchResultsFeed}
			state={state}
			subject="results list"
			header={<Text style={styles.intro}>How recent launches went.</Text>}
		>
			{({ updated_at, launches }) => {
				const updated = parseTime(updated_at);
				const outdated = updated !== undefined && isOutdated(updated, now);
				return (
					<>
						{outdated && (
							<Text style={styles.outdated}>
								Last updated {formatDayAndTime(updated)}. Newer results may be missing.
							</Text>
						)}
						{!launches.length && <Text style={styles.intro}>There are no launch results yet.</Text>}
						{launches.length > 0 && (
							<View style={styles.list}>
								{launches.map((result, index) => (
									<View key={result.id} style={index > 0 && styles.divider}>
										<ResultRow result={result} />
									</View>
								))}
							</View>
						)}
						<Text style={styles.footnote}>
							{updated !== undefined && !outdated && `Updated ${formatDayAndTime(updated)}. `}
							Dates are in your time zone.{" "}
							<Text
								accessibilityRole="link"
								style={styles.link}
								onPress={() => void WebBrowser.openBrowserAsync("https://thespacedevs.com")}
							>
								Data from The Space Devs
							</Text>
						</Text>
					</>
				);
			}}
		</FeedScreen>
	);
}

const styles = StyleSheet.create({
	intro: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	outdated: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	list: {
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
		overflow: "hidden",
	},
	divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
	summary: { padding: 16, gap: 4 },
	pressed: { opacity: 0.7 },
	title: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" },
	subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20 },
	date: { color: colors.secondary, fontSize: 14, lineHeight: 20 },
	// As wide as its words, however large the text is set.
	outcome: {
		alignSelf: "flex-start",
		marginTop: 4,
		paddingHorizontal: 10,
		paddingVertical: 3,
		borderRadius: 10,
		borderWidth: 1,
		fontSize: 14,
		fontWeight: "600",
	},
	reason: { marginTop: 4, color: colors.secondary, fontSize: 15, lineHeight: 21 },
	toggle: { marginTop: 4, color: colors.accent, fontSize: 14, fontWeight: "600" },
	details: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
	detail: { gap: 2 },
	label: { color: colors.muted, fontSize: 14 },
	value: { color: colors.secondary, fontSize: 15, lineHeight: 22 },
	footnote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
	link: { color: colors.accent },
});

const tones = StyleSheet.create({
	good: { color: colors.accent, borderColor: colors.accent },
	bad: { color: colors.warning, borderColor: colors.warning },
	open: { color: colors.secondary, borderColor: colors.muted },
});
