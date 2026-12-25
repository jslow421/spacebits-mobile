import { Link, type Href } from "expo-router";
import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/theme";

/** How the text asks for a reload. Browsers have no pull to refresh, so the screen has a button there. */
export const howToRefresh = () => (Platform.OS === "web" ? "Press Refresh" : "Pull down");

interface Props {
	title: string;
	/** The tab with the rest of it. */
	more?: { label: string; href: Href };
	children: ReactNode;
}

/** One part of the Tonight screen. */
export function TonightSection({ title, more, children }: Props) {
	return (
		<View style={styles.section}>
			<View style={styles.header}>
				<Text style={styles.heading} accessibilityRole="header">
					{title}
				</Text>
				{more && (
					<Link href={more.href} asChild>
						<Pressable accessibilityRole="link" hitSlop={12}>
							<Text style={styles.more}>{more.label}</Text>
						</Pressable>
					</Link>
				)}
			</View>
			{children}
		</View>
	);
}

export const tonightStyles = StyleSheet.create({
	card: {
		padding: 16,
		gap: 6,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	eyebrow: { color: colors.accent, fontSize: 14, fontWeight: "600" },
	title: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: "600" },
	value: { color: colors.secondary, fontSize: 15, lineHeight: 21 },
	text: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	warning: { color: colors.warning, fontSize: 15, lineHeight: 21 },
	footnote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
	link: { color: colors.accent },
});

const styles = StyleSheet.create({
	section: { gap: 10, marginTop: 8 },
	header: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
	heading: { flexShrink: 1, color: colors.text, fontSize: 20, fontWeight: "700" },
	more: { color: colors.accent, fontSize: 15, fontWeight: "600" },
});
