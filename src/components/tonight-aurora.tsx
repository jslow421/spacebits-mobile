import * as WebBrowser from "expo-web-browser";
import { StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { spaceWeatherFeed } from "@/api/feeds";
import { formatDayAndTime } from "@/lib/format";
import type { Night } from "@/lib/night";
import {
	availableProduct,
	describeKp,
	formatKp,
	getNightOutlook,
	kpKindLabels,
	type Geomagnetic,
} from "@/lib/space-weather";
import { colors } from "@/theme";

import { FeedContent } from "./feed-screen";
import { howToRefresh, TonightSection, tonightStyles } from "./tonight-section";

const source = "https://www.swpc.noaa.gov/products/3-day-geomagnetic-forecast";

function Outlook({ geomagnetic, now, night }: { geomagnetic: Geomagnetic; now: number; night: Night }) {
	// Once the night is under way, only what is left of it counts: a period that has ended can't still be forecast.
	const isUnderWay = now > night.start;
	const { peak, coverage } = getNightOutlook(geomagnetic, { start: Math.max(night.start, now), end: night.end });
	const span = isUnderWay ? "the rest of tonight" : "tonight";
	if (!peak) return <Text style={tonightStyles.text}>NOAA’s forecast doesn’t cover {span}.</Text>;

	const start = Date.parse(peak.startsAtUtc);
	return (
		<View style={tonightStyles.card} accessible>
			<Text style={tonightStyles.eyebrow}>
				{coverage === "full" ? `Peak ${isUnderWay ? "for " : ""}${span}` : "Peak in the hours forecast"}
			</Text>
			<View style={styles.reading}>
				<Text style={styles.kp}>Kp {formatKp(peak.kp)}</Text>
				{peak.noaaScale && <Text style={styles.scale}>{peak.noaaScale}</Text>}
			</View>
			<Text style={tonightStyles.value}>{describeKp(peak)}</Text>
			<Text style={tonightStyles.text}>
				{kpKindLabels[peak.kind]} for {formatDayAndTime(start)} to{" "}
				{formatDayAndTime(start + geomagnetic.periodHours * 60 * 60_000)}
			</Text>
			{coverage === "partial" && (
				<Text style={tonightStyles.warning}>
					{isUnderWay
						? "The forecast doesn’t cover all of the rest of tonight."
						: "The forecast covers only part of the night."}
				</Text>
			)}
		</View>
	);
}

export function TonightAurora({ now, night }: { now: number; night: Night }) {
	const state = useFeed(spaceWeatherFeed);

	return (
		<TonightSection title="Aurora outlook">
			<FeedContent feed={spaceWeatherFeed} state={state} subject="geomagnetic forecast" compact>
				{({ geomagnetic }) => {
					const current = availableProduct(geomagnetic, now);
					return (
						<>
							{current ? (
								<Outlook geomagnetic={current} now={now} night={night} />
							) : (
								<Text style={tonightStyles.text}>
									{geomagnetic
										? `The last geomagnetic forecast has expired. ${howToRefresh()} to check for a newer one.`
										: "NOAA’s geomagnetic forecast is unavailable right now."}
								</Text>
							)}
							<Text style={tonightStyles.footnote}>
								Kp rates how disturbed Earth’s magnetic field is, from 0 to 9, for the whole planet. It
								doesn’t say whether aurora can be seen from where you are.{" "}
								<Text
									accessibilityRole="link"
									style={tonightStyles.link}
									onPress={() => void WebBrowser.openBrowserAsync(source)}
								>
									NOAA SWPC forecast
								</Text>
							</Text>
						</>
					);
				}}
			</FeedContent>
		</TonightSection>
	);
}

const styles = StyleSheet.create({
	reading: { flexDirection: "row", alignItems: "center", gap: 10 },
	kp: { color: colors.text, fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"] },
	scale: {
		color: colors.warning,
		fontSize: 14,
		fontWeight: "600",
		paddingHorizontal: 6,
		paddingVertical: 2,
		borderRadius: 6,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.warning,
	},
});
