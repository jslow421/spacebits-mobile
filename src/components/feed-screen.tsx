import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import type { Feed, FeedState } from "@/api/feed";
import { colors } from "@/theme";

interface FeedScreenProps<T> {
	/** What a pull or "Try again" reloads. */
	feed: Pick<Feed<unknown>, "refresh">;
	/** `data` is what there is to show, which need not come straight from the feed. */
	state: FeedState<T>;
	/** What the feed holds, for the loading and error text, such as "launch schedule". */
	subject: string;
	children: (data: T) => ReactNode;
	/** Shown above everything, whether or not the feed has loaded. */
	header?: ReactNode;
}

/** A scrolling screen with pull to refresh and the loading and error states every feed needs. */
export function FeedScreen<T>({ feed, state, subject, children, header }: FeedScreenProps<T>) {
	const [isPulling, setIsPulling] = useState(false);
	const { data, failed, isLoading } = state;

	async function pull() {
		setIsPulling(true);
		await feed.refresh();
		setIsPulling(false);
	}

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			// So that a button under an open keyboard takes one press, not two.
			keyboardShouldPersistTaps="handled"
			automaticallyAdjustKeyboardInsets
			contentContainerStyle={styles.content}
			refreshControl={
				<RefreshControl
					refreshing={isPulling}
					onRefresh={pull}
					tintColor={colors.accent}
					colors={[colors.accent]}
					progressBackgroundColor={colors.surface}
				/>
			}
		>
			{header}
			{failed && (
				<View style={styles.notice} accessibilityLiveRegion="polite">
					<Text style={styles.noticeText}>
						{data
							? `Couldn’t refresh the ${subject}. Showing the last update.`
							: `The ${subject} is unavailable right now.`}
					</Text>
					<Pressable
						accessibilityRole="button"
						disabled={isLoading}
						onPress={() => void feed.refresh()}
						hitSlop={12}
						style={({ pressed }) => (pressed || isLoading) && styles.dimmed}
					>
						<Text style={styles.retry}>{isLoading ? "Trying again…" : "Try again"}</Text>
					</Pressable>
				</View>
			)}
			{data
				? children(data)
				: !failed && (
						<ActivityIndicator
							accessibilityLabel={`Loading the ${subject}`}
							color={colors.accent}
							style={styles.loading}
						/>
					)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
	loading: { marginTop: 64 },
	notice: {
		gap: 12,
		padding: 16,
		borderRadius: 16,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	noticeText: { color: colors.secondary, fontSize: 15, lineHeight: 21 },
	retry: { color: colors.accent, fontSize: 15, fontWeight: "600" },
	dimmed: { opacity: 0.6 },
});
