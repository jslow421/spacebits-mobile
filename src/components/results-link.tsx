import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/theme";

/** The way to the results of launches that have gone. */
export function ResultsLink() {
	return (
		<Link href="/launches/results" asChild>
			<Pressable accessibilityRole="button" style={styles.row}>
				<View style={styles.text}>
					<Text style={styles.title}>Launch results</Text>
					<Text style={styles.subtitle}>How recent launches went</Text>
				</View>
				<SymbolView
					name={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }}
					tintColor={colors.muted}
					size={20}
				/>
			</Pressable>
		</Link>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		padding: 16,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	text: { flex: 1, gap: 2 },
	title: { color: colors.text, fontSize: 16, fontWeight: "600" },
	subtitle: { color: colors.muted, fontSize: 14 },
});
