import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import type { Feed, FeedState } from "@/api/feed";
import { colors } from "@/theme";

import { RefreshScreen } from "./refresh-screen";

interface FeedContentProps<T> {
	/** What a pull or "Try again" reloads. */
	feed: Pick<Feed<unknown>, "refresh">;
	/** `data` is what there is to show, which need not come straight from the feed. */
	state: FeedState<T>;
	/** What the feed holds, for the loading and error text, such as "launch schedule". */
	subject: string;
	children: (data: T) => ReactNode;
	/** For one part of a screen, where the spinner needs less room. */
	compact?: boolean;
}

/** A feed's content, with the loading and error states every feed needs. */
export function FeedContent<T>({ feed, state, subject, children, compact }: FeedContentProps<T>) {
	const { data, failed, isLoading } = state;

	return (
		<>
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
							style={!compact && styles.loading}
						/>
					)}
		</>
	);
}

interface FeedScreenProps<T> extends Omit<FeedContentProps<T>, "compact"> {
	/** Shown above everything, whether or not the feed has loaded. */
	header?: ReactNode;
}

/** A whole screen for one feed. */
export function FeedScreen<T>({ header, ...content }: FeedScreenProps<T>) {
	return (
		<RefreshScreen onRefresh={() => content.feed.refresh()}>
			{header}
			<FeedContent {...content} />
		</RefreshScreen>
	);
}

const styles = StyleSheet.create({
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
