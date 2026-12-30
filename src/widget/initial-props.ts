// The widget's layouts import this while the app is being built, where only relative imports of values resolve.
import type { WidgetProps } from "../lib/widget";

/** What the widget shows before the app has ever loaded the schedule. */
export const initialProps: WidgetProps = {
	title: "Next launch",
	subtitle: "",
	label: "",
	date: "Open SpaceBits to load the schedule",
	time: "",
	url: "spacebits://launches",
	footer: "Data by The Space Devs",
};
