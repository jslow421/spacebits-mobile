import * as WebBrowser from "expo-web-browser";
import { StyleSheet, Text } from "react-native";

import { colors } from "@/theme";

/** The credit that goes wherever the launch schedule is shown. Sits inside a line of text. */
export function SpaceDevsLink() {
	return (
		<Text
			accessibilityRole="link"
			style={styles.link}
			onPress={() => void WebBrowser.openBrowserAsync("https://thespacedevs.com/llapi")}
		>
			Data from The Space Devs
		</Text>
	);
}

const styles = StyleSheet.create({
	link: { color: colors.accent },
});
