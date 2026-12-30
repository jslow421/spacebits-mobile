import { Column, Text } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, openURL, padding } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget } from "expo-widgets";

import type { WidgetProps } from "../lib/widget";

import { initialProps } from "./initial-props";

// The widget runs this function on its own, apart from the app. It can use its arguments and the components and
// modifiers of Expo UI, and nothing else declared outside it, so the colors of src/theme.ts are repeated here.
// Android doesn't say how big the widget is, so one layout has to do for both sizes. Its lines and margins have
// to fit the minHeight in app.json, so there's no space between them.
function NextLaunch(props: WidgetProps) {
	"widget";
	const textColor = "#f7f9fc";
	const muted = "#94a3b8";
	return (
		<Column
			modifiers={[
				fillMaxSize(),
				background("#06090f"),
				cornerRadius(16),
				padding(10, 5, 10, 5),
				openURL(props.url),
			]}
		>
			<Text color={textColor} maxLines={1} style={{ fontSize: 14, fontWeight: "bold" }}>
				{props.title}
			</Text>
			{props.subtitle !== "" && (
				<Text color={muted} maxLines={1} style={{ fontSize: 11 }}>
					{props.subtitle}
				</Text>
			)}
			{props.label !== "" && (
				<Text color="#53eafd" maxLines={1} style={{ fontSize: 11 }}>
					{props.label}
				</Text>
			)}
			{/* Without a time the date is a sentence, which needs the room. */}
			<Text color={textColor} maxLines={props.time === "" ? 3 : 1} style={{ fontSize: 14, fontWeight: "bold" }}>
				{props.date}
			</Text>
			{props.time !== "" && (
				<Text color={textColor} maxLines={1} style={{ fontSize: 14 }}>
					{props.time}
				</Text>
			)}
			{/* A widget written before an upgrade has no footer, and its data is from the old source. */}
			<Text color={muted} maxLines={1} style={{ fontSize: 9 }}>
				{props.footer || "Data by RocketLaunch.Live"}
			</Text>
		</Column>
	);
}

export default createWidget("NextLaunch", NextLaunch, initialProps);
