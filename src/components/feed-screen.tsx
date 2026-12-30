import { useEffect, useState, type ReactNode } from "react";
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

/** Whether a feed that asked to be left alone for a while still is. Renders again when the time is up. */
function useIsWaiting(retryAt: number | undefined): boolean {
	const [over, setOver] = useState<number>();

	useEffect(() => {
		if (retryAt === undefined) return;
		const timer = setTimeout(() => setOver(retryAt), Math.max(0, retryAt - Date.now()));
		return () => clearTimeout(timer);
	}, [retryAt]);

	return retryAt !== undefined && over !== retryAt;
}

function failure(subject: string, hasData: boolean, problem: FeedState<unknown>["problem"]): string {
	if (problem === "offline") {
		return hasData
			? `You appear to be offline. Showing the last update of the ${subject}.`
			: `You appear to be offline, so the ${subject} can’t be loaded.`;
	}
	return hasData
		? `Couldn’t refresh the ${subject}. Showing the last update.`
		: `The ${subject} is unavailable right now.`;
}

/** A feed's content, with the loading and error states every feed needs. */
export function FeedContent<T>({ feed, state, subject, children, compact }: FeedContentProps<T>) {
	const { data, failed, isLoading, problem, retryAt } = state;
	const isWaiting = useIsWaiting(retryAt);

	return (
		<>
			{failed && (
				<View style={styles.notice} accessibilityLiveRegion="polite">
					<Text style={styles.noticeText}>{failure(subject, data !== undefined, problem)}</Text>
					<Pressable
						accessibilityRole="button"
						disabled={isLoading || isWaiting}
						onPress={() => void feed.refresh()}
						hitSlop={12}
						style={({ pressed }) => (pressed || isLoading || isWaiting) && styles.dimmed}
					>
						<Text style={styles.retry}>
							{isLoading ? "Trying again…" : isWaiting ? "Try again in a minute" : "Try again"}
						</Text>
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
