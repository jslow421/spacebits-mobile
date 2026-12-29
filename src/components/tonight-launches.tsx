import { Image } from "expo-image";
import { Link } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { formatDayAndTime, launchWhen } from "@/lib/format";
import { isStale, launchesBefore, launchSubtitle, launchTitle, nextLaunch } from "@/lib/launches";
import type { Night } from "@/lib/night";
import { rocketImage } from "@/lib/rocket-image";
import { colors } from "@/theme";

import { FeedContent } from "./feed-screen";
import { ScheduleWarning } from "./schedule-warning";
import { TonightSection, tonightStyles } from "./tonight-section";

function LaunchRow({ launch, now }: { launch: Launch; now: number }) {
	return (
		// The anchor keeps the list underneath, as when a launch is opened from an alert.
		<Link href={{ pathname: "/launches/[id]", params: { id: launch.id } }} withAnchor asChild>
			<Pressable accessibilityRole="button" style={styles.row}>
				<Image source={rocketImage(launch.vehicle?.name)} style={styles.thumbnail} contentFit="cover" />
				<View style={styles.rowText}>
					<Text style={styles.title} numberOfLines={2}>
						{launchTitle(launch)}
					</Text>
					<Text style={styles.subtitle} numberOfLines={1}>
						{launchSubtitle(launch)}
					</Text>
					<Text style={styles.when}>{launchWhen(launch, now)}</Text>
				</View>
			</Pressable>
		</Link>
	);
}

function Schedule({ launches, now, night }: { launches: Launch[]; now: number; night: Night }) {
	const soon = launchesBefore(launches, night.end, now);
	const current = launches.filter((launch) => !isStale(launch, now));
	const later = soon.length ? undefined : nextLaunch(current, now);
	const shown = later ? [later] : soon;
	return (
		<>
			{!soon.length && (
				<Text style={tonightStyles.text}>
					{later
						? `No launch has a time set before ${formatDayAndTime(night.end)}. Next on the schedule:`
						: "No upcoming launches are listed right now."}
				</Text>
			)}
			{shown.length > 0 && (
				<View style={styles.list}>
					{shown.map((launch, index) => (
						<View key={launch.id} style={index > 0 && styles.divider}>
							<LaunchRow launch={launch} now={now} />
						</View>
					))}
				</View>
			)}
			<Text style={tonightStyles.footnote}>
				<Text
					accessibilityRole="link"
					style={tonightStyles.link}
					onPress={() => void WebBrowser.openBrowserAsync("https://www.rocketlaunch.live")}
				>
					Data by RocketLaunch.Live
				</Text>
			</Text>
		</>
	);
}

export function TonightLaunches({ now, night }: { now: number; night: Night }) {
	const state = useFeed(launchesFeed);

	return (
		<TonightSection title="Launches before morning" more={{ label: "All launches", href: "/launches" }}>
			<FeedContent feed={launchesFeed} state={state} subject="launch schedule" compact>
				{({ collected_at, launches: { result } }) => (
					<>
						<ScheduleWarning collectedAt={collected_at} now={now} />
						<Schedule launches={result} now={now} night={night} />
					</>
				)}
			</FeedContent>
		</TonightSection>
	);
}

const styles = StyleSheet.create({
	list: {
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
		overflow: "hidden",
	},
	divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
	row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
	thumbnail: { width: 52, height: 52, borderRadius: 10 },
	rowText: { flex: 1, gap: 2 },
	title: { color: colors.text, fontSize: 16, fontWeight: "600" },
	subtitle: { color: colors.muted, fontSize: 14 },
	when: { color: colors.secondary, fontSize: 14, fontWeight: "500" },
});
