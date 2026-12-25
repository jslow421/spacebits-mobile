import { useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";

import { colors } from "@/theme";

/** A scrolling screen with pull to refresh. */
export function RefreshScreen({ onRefresh, children }: { onRefresh: () => Promise<unknown>; children: ReactNode }) {
	const [isPulling, setIsPulling] = useState(false);

	async function pull() {
		setIsPulling(true);
		await onRefresh();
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
			{children}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
});
