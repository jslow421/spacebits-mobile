import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import type { Launch } from "@/api/models";
import { isOver, launchTitle } from "@/lib/launches";
import { remindersSupported } from "@/reminders/notifications";
import { useReminders } from "@/reminders/store";
import { toggleReminder } from "@/reminders/toggle";
import { colors } from "@/theme";

interface Props {
	launch: Launch;
	now: number;
	style?: StyleProp<ViewStyle>;
}

/** Whether a launch's bell is on, and whether it has one to show at all. */
export function useBell(launch: Launch, now: number) {
	const isOn = useReminders().followed.some(({ id }) => id === launch.id);
	// There's nothing to be reminded of once the time, or the whole of the date, has passed.
	return { isOn, isShown: remindersSupported() && (isOn || !isOver(launch, now)) };
}

/**
 * Keep this beside a pressable row, not inside it: a screen reader can't reach a control nested in another.
 */
export function BellButton({ launch, now, style }: Props) {
	const { isOn, isShown } = useBell(launch, now);
	if (!isShown) return null;

	return (
		<Pressable
			accessibilityRole="switch"
			accessibilityLabel={`Reminders for ${launchTitle(launch)}`}
			accessibilityState={{ checked: isOn }}
			onPress={() => void toggleReminder(launch)}
			style={({ pressed }) => [styles.button, style, pressed && styles.pressed]}
		>
			<SymbolView
				name={
					isOn
						? { ios: "bell.fill", android: "notifications_active" }
						: { ios: "bell", android: "notifications" }
				}
				tintColor={isOn ? colors.accent : colors.muted}
				size={24}
			/>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
	pressed: { opacity: 0.6 },
});
