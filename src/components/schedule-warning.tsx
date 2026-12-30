import { StyleSheet, Text } from "react-native";

import { formatAge } from "@/lib/format";
import { collectionTime, isScheduleOutdated } from "@/lib/launches";
import { colors } from "@/theme";

interface Props {
	collectedAt: string | undefined;
	now: number;
}

/** Says how old the schedule on screen is, once that's old enough to matter. */
export function ScheduleWarning({ collectedAt, now }: Props) {
	if (!isScheduleOutdated(collectedAt, now)) return null;
	return (
		<Text style={styles.warning} accessibilityLiveRegion="polite">
			Last updated {formatAge(now - collectionTime(collectedAt)!)}. Launch times may have changed.
		</Text>
	);
}

const styles = StyleSheet.create({
	warning: { color: colors.warning, fontSize: 14, lineHeight: 20 },
});
