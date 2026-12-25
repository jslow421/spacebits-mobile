import { StyleSheet, Text, View } from "react-native";

import { colors } from "@/theme";

export interface SimpleListItem {
	key: string;
	title: string;
	detail?: string;
	flag?: string;
}

export function SimpleList({ summary, items }: { summary: string; items: SimpleListItem[] }) {
	return (
		<>
			<Text style={styles.detail}>{summary}</Text>
			{items.length > 0 && (
				<View style={styles.list}>
					{items.map((item, index) => (
						<View key={item.key} accessible style={[styles.row, index > 0 && styles.divider]}>
							<Text style={styles.title}>{item.title}</Text>
							{item.detail && <Text style={styles.detail}>{item.detail}</Text>}
							{item.flag && <Text style={styles.flag}>{item.flag}</Text>}
						</View>
					))}
				</View>
			)}
		</>
	);
}

const styles = StyleSheet.create({
	list: {
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	row: { padding: 16, gap: 4 },
	divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
	title: { color: colors.text, fontSize: 16, fontWeight: "600" },
	detail: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	flag: { color: colors.warning, fontSize: 14, fontWeight: "500" },
});
