import { useEffect, useRef, useState } from "react";
import {
	AccessibilityInfo,
	Dimensions,
	Platform,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
	type ScaledSize,
} from "react-native";

import type { Look } from "@/lib/iss/orbit";
import { arrowAngle, guidance, instructions, isDisturbedField, toTrueNorth } from "@/lib/iss/pointing";
import { colors } from "@/theme";

import { useOrientation } from "./use-orientation";

const gaugeHeight = 200;
const announceEvery = 2_000;

/** Held in state, so that folding or unfolding a phone is noticed. */
function useScreenSize() {
	const [size, setSize] = useState(() => Dimensions.get("screen"));
	useEffect(() => {
		const subscription = Dimensions.addEventListener("change", (sizes: { screen: ScaledSize }) =>
			setSize(sizes.screen),
		);
		return () => subscription.remove();
	}, []);
	return size;
}

/**
 * Why there can be no arrow, if there can't. The sensors' axes are fixed to the device, so the arrow is only right
 * with the picture the usual way up on it, which is only certain on a phone.
 */
function useArrowProblem(): string | undefined {
	const { width, height } = useWindowDimensions();
	const screen = useScreenSize();
	// A browser has no compass to begin with, and says so.
	if (Platform.OS === "web") return;
	// The screen, not the window: split screen can leave a tablet with a window the shape of a phone's.
	const isTablet = Platform.OS === "ios" ? Platform.isPad : Math.min(screen.width, screen.height) >= 600;
	if (isTablet) return "The arrow only works on a phone, so there’s none on a tablet or other large screen.";
	if (width > height) return "The arrow needs an upright screen, so there’s none while it’s wider than it is tall.";
}

/**
 * Has VoiceOver say the latest message, no more often than it can get through one. The last is always said. Android
 * reads the live region out by itself.
 */
function useAnnouncement(message: string | undefined) {
	const said = useRef({ message: "", at: 0 });

	useEffect(() => {
		if (Platform.OS !== "ios" || !message || message === said.current.message) return;
		const say = () => {
			said.current = { message, at: Date.now() };
			AccessibilityInfo.announceForAccessibility(message);
		};
		const timer = setTimeout(say, Math.max(0, said.current.at + announceEvery - Date.now()));
		return () => clearTimeout(timer);
	}, [message]);
}

function Marker({ label, elevation, isTarget }: { label: string; elevation: number; isTarget?: boolean }) {
	const bottom = (Math.max(0, Math.min(90, elevation)) / 90) * gaugeHeight;
	// The labels sit on opposite sides, so that they stay legible when the two lines meet.
	return (
		<View style={[styles.marker, { bottom: bottom - 10 }]}>
			<Text style={[styles.markerLabel, styles.left, isTarget && styles.accent]} maxFontSizeMultiplier={1.2}>
				{isTarget ? label : ""}
			</Text>
			<View style={[styles.line, isTarget && styles.targetLine]} />
			<Text style={styles.markerLabel} maxFontSizeMultiplier={1.2}>
				{isTarget ? "" : label}
			</Text>
		</View>
	);
}

/** Heights above the horizon, of the target and of where the phone points. */
function ElevationGauge({ target, phone }: { target: number; phone: number }) {
	return (
		<View
			accessible
			accessibilityRole="image"
			accessibilityLabel={`Target ${Math.round(target)}° up, phone pointing ${Math.round(phone)}° up`}
			style={styles.gauge}
		>
			<Text style={styles.scale} maxFontSizeMultiplier={1.2}>
				Overhead
			</Text>
			<View style={styles.scaleArea}>
				<View style={styles.track} />
				<Marker label="Target" elevation={target} isTarget />
				<Marker label="Phone" elevation={phone} />
			</View>
			<Text style={styles.scale} maxFontSizeMultiplier={1.2}>
				Horizon
			</Text>
		</View>
	);
}

function Arrow({ angle }: { angle: number }) {
	return (
		<View testID="arrow" style={[styles.arrow, { transform: [{ rotate: `${Math.round(angle)}deg` }] }]}>
			<View style={styles.head} />
			<View style={styles.shaft} />
		</View>
	);
}

interface Props {
	/** Whether to follow the sensors. */
	isOn: boolean;
	/** From true north. */
	target: Look;
	/** At the viewing place. */
	declination: number;
}

/** The arrow and gauge that lead the top edge of the phone to the target. */
export function Pointer({ isOn, target, declination }: Props) {
	const problem = useArrowProblem();
	const orientation = useOrientation(isOn && !problem);
	const [side, setSide] = useState(0);

	const reading = !problem && orientation.status === "reading" ? orientation : undefined;
	const phone = reading && toTrueNorth(reading.look, declination);
	const advice = phone && guidance(phone, target, side);
	const turning = Math.sign(advice?.turn ?? 0);
	if (turning && turning !== side) setSide(turning);
	useAnnouncement(advice && instructions(advice).join(", "));

	if (problem) return <Text style={styles.warning}>{problem} Use the directions below.</Text>;
	if (orientation.status === "unavailable") return <Text style={styles.warning}>{orientation.reason}</Text>;
	return (
		<View style={styles.card}>
			<Text style={styles.text}>Point the top of your phone at the sky, like a TV remote.</Text>
			{advice && phone ? (
				<>
					<View style={styles.row}>
						<View style={[styles.dial, advice.onTarget && styles.found]} accessible={false}>
							{advice.onTarget ? <View style={styles.dot} /> : <Arrow angle={arrowAngle(advice)} />}
						</View>
						<ElevationGauge target={target.elevation} phone={phone.elevation} />
					</View>
					<View style={styles.instructions} accessibilityLiveRegion="polite">
						{instructions(advice).map((line) => (
							<Text key={line} style={[styles.instruction, advice.onTarget && styles.accent]}>
								{line}
							</Text>
						))}
					</View>
				</>
			) : (
				<Text style={styles.waiting}>Waiting for the compass. Move your phone in a figure eight.</Text>
			)}
			{reading && isDisturbedField(reading.strength) && (
				<Text style={styles.warning}>
					Something is disturbing the compass, so the arrow may be wrong. Move away from metal and magnets.
				</Text>
			)}
			<Text style={styles.note}>
				Phone compasses can be off. Move your phone in a figure eight to settle it, and keep away from metal.
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		padding: 16,
		gap: 12,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
	dial: {
		width: 180,
		height: 180,
		flexShrink: 1,
		borderRadius: 90,
		borderWidth: 2,
		borderColor: colors.border,
		alignItems: "center",
		justifyContent: "center",
	},
	found: { borderWidth: 6, borderColor: colors.accent },
	dot: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent },
	arrow: { height: 128, alignItems: "center" },
	head: {
		width: 0,
		height: 0,
		borderLeftWidth: 40,
		borderRightWidth: 40,
		borderBottomWidth: 56,
		borderLeftColor: "transparent",
		borderRightColor: "transparent",
		borderBottomColor: colors.accent,
	},
	shaft: {
		width: 24,
		height: 72,
		borderBottomLeftRadius: 6,
		borderBottomRightRadius: 6,
		backgroundColor: colors.accent,
	},
	gauge: { width: 128, alignItems: "center", gap: 10 },
	scaleArea: { width: "100%", height: gaugeHeight },
	track: {
		position: "absolute",
		left: "50%",
		marginLeft: -3,
		width: 6,
		height: gaugeHeight,
		borderRadius: 3,
		backgroundColor: colors.border,
	},
	marker: { position: "absolute", width: "100%", height: 20, flexDirection: "row", alignItems: "center", gap: 6 },
	markerLabel: { flex: 1, color: colors.text, fontSize: 13, fontWeight: "600" },
	left: { textAlign: "right" },
	line: { width: 28, height: 4, borderRadius: 2, backgroundColor: colors.text },
	targetLine: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
	scale: { color: colors.muted, fontSize: 12 },
	instructions: { alignItems: "center", minHeight: 68, justifyContent: "center" },
	instruction: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700", textAlign: "center" },
	accent: { color: colors.accent },
	waiting: { color: colors.text, fontSize: 17, lineHeight: 24, textAlign: "center", paddingVertical: 24 },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
});
