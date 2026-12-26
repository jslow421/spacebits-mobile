import * as WebBrowser from "expo-web-browser";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { deepSpaceFeed } from "@/api/feeds";
import { CountdownTimer } from "@/components/countdown";
import { FeedContent } from "@/components/feed-screen";
import { RefreshScreen } from "@/components/refresh-screen";
import { useNow } from "@/components/use-now";
import { formatDayAndTime, formatUtc, formatWhole } from "@/lib/format";
import {
	formatSignalTime,
	freshnessOf,
	kilometers,
	leadTime,
	voyagerEstimate,
	type Estimate,
	type Ping,
} from "@/lib/voyager";
import { remindersSupported } from "@/reminders/notifications";
import { allowExactTiming, openSettings } from "@/reminders/toggle";
import { colors } from "@/theme";
import { sendPing } from "@/voyager/send";
import { usePingState } from "@/voyager/store";

const source = "https://ssd.jpl.nasa.gov/horizons/";

function Action({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}>
			<Text style={styles.action}>{label}</Text>
		</Pressable>
	);
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
	return (
		<View style={styles.fact} accessible>
			<Text style={styles.label}>{label}</Text>
			<Text style={styles.value}>{value}</Text>
			{note && <Text style={styles.label}>{note}</Text>}
		</View>
	);
}

/** What will and won't happen when the ping arrives, going by what the system is holding. */
function AlertStatus({ arrivesAt, now }: { arrivesAt: number; now: number }) {
	const { held, permitted, exact, channelOff } = usePingState();

	if (!remindersSupported()) {
		return <Text style={styles.warning}>A browser can’t set notifications, so no alert will come.</Text>;
	}
	if (!permitted || channelOff) {
		return (
			<>
				<Text style={styles.warning}>
					{permitted
						? "“Voyager ping” notifications are turned off, so no alert will come."
						: "Notifications are turned off for SpaceBits, so no alert will come."}
				</Text>
				<Action label="Open Settings" onPress={openSettings} />
			</>
		);
	}
	if (held === undefined) return <Text style={styles.text}>Setting the alert…</Text>;
	if (!held) {
		// Too close to the arrival to set one, so there is nothing to retry.
		return arrivesAt > now + leadTime ? (
			<Text style={styles.warning}>Couldn’t set the alert. Open the app again to retry.</Text>
		) : null;
	}
	return (
		<>
			<Text style={styles.text}>An alert is set for when it arrives.</Text>
			{!exact && (
				<>
					<Text style={styles.warning}>
						The alert may come late, because Android isn’t allowing exact alarms.
					</Text>
					<Action label="Allow exact timing" onPress={() => void allowExactTiming()} />
				</>
			)}
		</>
	);
}

/** The last ping, on its way or arrived. */
function PingStatus({ ping: { sentAt, arrivesAt }, now }: { ping: Ping; now: number }) {
	const hasArrived = now >= arrivesAt;
	return (
		<View style={styles.card}>
			<Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion="polite">
				{hasArrived ? "Your ping has arrived" : "Your ping is on its way"}
			</Text>
			{!hasArrived && <CountdownTimer until={arrivesAt} now={now} target="arrival" />}
			<Fact label="Sent" value={formatDayAndTime(sentAt)} />
			<Fact label={hasArrived ? "Arrived" : "Arrives"} value={formatDayAndTime(arrivesAt)} />
			{!hasArrived && <AlertStatus arrivesAt={arrivesAt} now={now} />}
		</View>
	);
}

function SendButton({ estimate }: { estimate: Estimate }) {
	const [isSending, setIsSending] = useState(false);

	async function press() {
		setIsSending(true);
		await sendPing(estimate);
		setIsSending(false);
	}

	return (
		<>
			<Pressable
				accessibilityRole="button"
				accessibilityState={{ disabled: isSending, busy: isSending }}
				disabled={isSending}
				onPress={() => void press()}
				style={({ pressed }) => [styles.primary, (pressed || isSending) && styles.dimmed]}
			>
				<Text style={styles.primaryText}>Send ping</Text>
			</Pressable>
			{!remindersSupported() && (
				<Text style={styles.text}>No alert will come in a browser. Come back here to see it arrive.</Text>
			)}
		</>
	);
}

interface EstimateProps {
	estimate?: Estimate;
	now: number;
	/** The send button, when a ping can be sent. */
	children: ReactNode;
}

function Distance({ estimate, now, children }: EstimateProps) {
	const freshness = estimate && freshnessOf(estimate, now);

	if (!estimate || freshness === "expired") {
		return (
			<View style={styles.card}>
				<Text style={styles.warning}>
					{estimate
						? `The last estimate, for ${formatUtc(Date.parse(estimate.asOfUtc))}, is more than seven days old, so it isn’t shown and no ping can be sent.`
						: "There’s no distance estimate for Voyager 1 right now, so no ping can be sent."}
				</Text>
				<Action label="Check again" onPress={() => void deepSpaceFeed.refresh()} />
			</View>
		);
	}

	const asOf = Date.parse(estimate.asOfUtc);
	return (
		<>
			<View style={styles.card}>
				<Fact
					label="Distance from Earth"
					value={`${estimate.distanceAu.toFixed(2)} AU`}
					note={`${formatWhole(kilometers(estimate.distanceAu))} km`}
				/>
				<Fact label="One-way signal time" value={formatSignalTime(estimate.oneWayLightTimeSeconds)} />
				{freshness === "stale" && (
					<Text style={styles.warning}>This estimate is out of date: it’s more than 36 hours old.</Text>
				)}
				<Text style={styles.text}>
					Estimate for {formatUtc(asOf)} from{" "}
					<Text
						accessibilityRole="link"
						style={styles.link}
						onPress={() => void WebBrowser.openBrowserAsync(source)}
					>
						NASA/JPL Horizons
					</Text>
				</Text>
			</View>
			{children}
		</>
	);
}

export default function VoyagerScreen() {
	const state = useFeed(deepSpaceFeed);
	const { isLoaded, unreadable, unsaved, ping } = usePingState();
	const now = useNow();
	// Not knowing whether a ping is on its way is no time to send another.
	const canSend = isLoaded && (!ping || now >= ping.arrivesAt);

	return (
		<RefreshScreen onRefresh={() => deepSpaceFeed.refresh()}>
			<View style={styles.heading}>
				<Text style={styles.headline} accessibilityRole="header">
					Ping Voyager 1
				</Text>
				<Text style={styles.intro}>
					This is a simulation. Nothing is transmitted to Voyager 1: the app only times how long a radio
					signal would take to get there.
				</Text>
			</View>
			{unreadable && (
				<Text style={styles.warning}>Couldn’t read your saved ping. Close the app and open it again.</Text>
			)}
			{ping && unsaved && (
				<Text style={styles.warning} accessibilityLiveRegion="polite">
					Couldn’t save your ping. It counts for now, but may be gone when the app restarts.
				</Text>
			)}
			{ping && <PingStatus ping={ping} now={now} />}
			<FeedContent feed={deepSpaceFeed} state={state} subject="distance estimate">
				{(data) => {
					const estimate = voyagerEstimate(data, now);
					return (
						<Distance estimate={estimate} now={now}>
							{canSend && estimate && <SendButton estimate={estimate} />}
						</Distance>
					);
				}}
			</FeedContent>
		</RefreshScreen>
	);
}

const styles = StyleSheet.create({
	heading: { gap: 6 },
	headline: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700" },
	intro: { color: colors.secondary, fontSize: 16, lineHeight: 22 },
	card: {
		padding: 16,
		gap: 12,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	title: { color: colors.text, fontSize: 18, fontWeight: "600" },
	fact: { gap: 2 },
	label: { color: colors.muted, fontSize: 14 },
	value: { color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: "600", fontVariant: ["tabular-nums"] },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	link: { color: colors.accent },
	action: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	primary: {
		minHeight: 48,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: 14,
		borderCurve: "continuous",
		backgroundColor: colors.accent,
	},
	primaryText: { color: colors.background, fontSize: 16, fontWeight: "600" },
	dimmed: { opacity: 0.6 },
});
