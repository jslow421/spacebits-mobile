import { Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
	background,
	containerBackground,
	font,
	foregroundStyle,
	frame,
	lineLimit,
	minimumScaleFactor,
	padding,
	widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { WidgetProps } from "../lib/widget";

import { initialProps } from "./initial-props";

// The widget runs this function on its own, apart from the app. It can use its arguments and the components and
// modifiers of Expo UI, and nothing else declared outside it, so the colors of src/theme.ts are repeated here.
function NextLaunch(props: WidgetProps, environment: WidgetEnvironment) {
	"widget";
	const isSmall = environment.widgetFamily === "systemSmall";
	const textColor = "#f7f9fc";
	const muted = "#94a3b8";
	return (
		<VStack
			alignment="leading"
			spacing={2}
			modifiers={[
				frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
				// Before iOS 17 there are no content margins and no container background.
				...(environment.widgetContentMargins ? [] : [padding({ all: 16 }), background("#06090f")]),
				containerBackground("#06090f", "widget"),
				widgetURL(props.url),
			]}
		>
			{/* Text styles, unlike sizes, follow the person's text size. Lines shrink a little before being cut. */}
			<Text
				modifiers={[
					font({ textStyle: isSmall ? "subheadline" : "headline", weight: "bold" }),
					foregroundStyle(textColor),
					lineLimit(2),
					minimumScaleFactor(0.8),
				]}
			>
				{props.title}
			</Text>
			{!isSmall && props.subtitle !== "" && (
				<Text modifiers={[font({ textStyle: "footnote" }), foregroundStyle(muted), lineLimit(1)]}>
					{props.subtitle}
				</Text>
			)}
			<Spacer minLength={4} />
			{props.label !== "" && (
				<Text
					modifiers={[
						font({ textStyle: "caption" }),
						foregroundStyle("#53eafd"),
						lineLimit(1),
						// Room for "To be determined · old data" on the small size.
						minimumScaleFactor(0.7),
					]}
				>
					{props.label}
				</Text>
			)}
			<Text
				modifiers={[
					font({ textStyle: "subheadline", weight: "semibold" }),
					foregroundStyle(textColor),
					lineLimit(3),
					minimumScaleFactor(0.8),
				]}
			>
				{props.date}
			</Text>
			{props.time !== "" && (
				<Text
					modifiers={[
						font({ textStyle: "subheadline" }),
						foregroundStyle(textColor),
						lineLimit(1),
						minimumScaleFactor(0.8),
					]}
				>
					{props.time}
				</Text>
			)}
			{/* A widget written before an upgrade has no footer, and its data is from the old source. */}
			<Text
				modifiers={[
					font({ textStyle: "caption2" }),
					foregroundStyle(muted),
					lineLimit(1),
					minimumScaleFactor(0.7),
				]}
			>
				{props.footer || "Data by RocketLaunch.Live"}
			</Text>
		</VStack>
	);
}

export default createWidget("NextLaunch", NextLaunch, initialProps);
