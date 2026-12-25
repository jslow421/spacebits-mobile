import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { locationError, parseCoordinates, type Coordinates } from "@/lib/iss/location";
import { findDevicePlace, LocateError } from "@/iss/locate";
import { changePlace } from "@/iss/toggle";
import { openSettings } from "@/reminders/toggle";
import { colors } from "@/theme";

/** Some keyboards offer a comma for the decimal point, or a typographic minus. */
const tidy = (value: string) => value.replace(",", ".").replace("−", "-");

function Action({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}>
			<Text style={styles.action}>{label}</Text>
		</Pressable>
	);
}

function Field({
	label,
	value,
	hint,
	onChange,
}: Record<"label" | "value" | "hint", string> & {
	onChange: (value: string) => void;
}) {
	return (
		<View style={styles.field}>
			<Text style={styles.label}>{label}</Text>
			<TextInput
				accessibilityLabel={label}
				value={value}
				onChangeText={onChange}
				placeholder={hint}
				placeholderTextColor={colors.muted}
				// The plain number pads of iOS have no minus sign.
				keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"}
				autoCorrect={false}
				style={styles.input}
			/>
		</View>
	);
}

/** Says where passes are worked out for, and lets that be set, changed or cleared. */
export function ViewingPlace({ place }: { place?: Coordinates }) {
	const [isEditing, setIsEditing] = useState(false);
	const [isLocating, setIsLocating] = useState(false);
	const [problem, setProblem] = useState<{ message: string; blocked?: boolean }>();
	const [latitude, setLatitude] = useState("");
	const [longitude, setLongitude] = useState("");
	/** Goes up so that a position arriving late can't replace what was chosen since. */
	const request = useRef(0);

	function finish(next?: Coordinates) {
		request.current += 1;
		setIsEditing(false);
		setIsLocating(false);
		setProblem(undefined);
		setLatitude("");
		setLongitude("");
		void changePlace(next);
	}

	async function locate() {
		const current = ++request.current;
		setIsLocating(true);
		setProblem(undefined);
		try {
			const found = await findDevicePlace();
			if (current === request.current) finish(found);
		} catch (error) {
			if (current !== request.current) return;
			const { code, blocked } = error instanceof LocateError ? error : new LocateError(2);
			setProblem({ message: locationError(code), blocked });
			setIsLocating(false);
		}
	}

	function submit() {
		const entered = parseCoordinates(tidy(latitude), tidy(longitude));
		if (entered) finish(entered);
		else setProblem({ message: "Enter a latitude from −90 to 90 and a longitude from −180 to 180." });
	}

	function edit() {
		setLatitude(String(place?.latitude ?? ""));
		setLongitude(String(place?.longitude ?? ""));
		setIsEditing(true);
	}

	function cancel() {
		request.current += 1;
		setIsEditing(false);
		setIsLocating(false);
		setProblem(undefined);
	}

	return (
		<View style={styles.card}>
			<Text style={styles.title} accessibilityRole="header">
				Your viewing place
			</Text>
			{place && !isEditing ? (
				<>
					<Text style={styles.coordinates}>
						{place.latitude.toFixed(3)}°, {place.longitude.toFixed(3)}°
					</Text>
					<Text style={styles.text}>Saved only on this device.</Text>
					<View style={styles.actions}>
						<Action label="Change place" onPress={edit} />
						<Action label="Clear place" onPress={() => finish()} />
					</View>
				</>
			) : (
				<>
					<Text style={styles.text}>
						Find when the space station can be seen from where you are. Your coordinates are saved only on
						this device.
					</Text>
					<Pressable
						accessibilityRole="button"
						accessibilityState={{ disabled: isLocating, busy: isLocating }}
						disabled={isLocating}
						onPress={() => void locate()}
						style={({ pressed }) => [styles.primary, (pressed || isLocating) && styles.dimmed]}
					>
						<Text style={styles.primaryText}>
							{isLocating ? "Finding your location…" : "Use my location"}
						</Text>
					</Pressable>
					<Text style={styles.text}>Or enter decimal degrees. South and west are negative.</Text>
					<View style={styles.fields}>
						<Field label="Latitude" value={latitude} hint="41.88" onChange={setLatitude} />
						<Field label="Longitude" value={longitude} hint="-87.63" onChange={setLongitude} />
					</View>
					{problem && (
						<Text style={styles.warning} accessibilityLiveRegion="polite">
							{problem.message}
						</Text>
					)}
					<View style={styles.actions}>
						{problem?.blocked && <Action label="Open Settings" onPress={openSettings} />}
						<Action label="Save place" onPress={submit} />
						{place && <Action label="Cancel" onPress={cancel} />}
					</View>
				</>
			)}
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
	title: { color: colors.text, fontSize: 18, fontWeight: "600" },
	coordinates: { color: colors.text, fontSize: 22, fontWeight: "600" },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	actions: { flexDirection: "row", flexWrap: "wrap", gap: 24, minHeight: 24, alignItems: "center" },
	action: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	primary: {
		minHeight: 44,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: 12,
		borderCurve: "continuous",
		backgroundColor: colors.accent,
	},
	primaryText: { color: colors.background, fontSize: 16, fontWeight: "600" },
	dimmed: { opacity: 0.6 },
	fields: { flexDirection: "row", gap: 12 },
	field: { flex: 1, gap: 4 },
	label: { color: colors.secondary, fontSize: 14 },
	input: {
		width: "100%",
		minHeight: 44,
		paddingHorizontal: 12,
		borderRadius: 12,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.background,
		color: colors.text,
		fontSize: 16,
	},
});
