// A widget runs its layout on its own, from a string, so anything it takes from the file around it is missing
// there. These run each layout the same way, with only what the widget runtime provides.
import { createWidget } from "expo-widgets";

import type { WidgetProps } from "@/lib/widget";
import { initialProps } from "@/widget/initial-props";

import app from "../app.json";

// Typed here, as the project doesn't include Node's types.
const { runInNewContext } = require("node:vm") as {
	runInNewContext: (code: string, globals: object) => (...args: unknown[]) => unknown;
};

jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	// As in the widget runtime, where a native view is just its name.
	requireNativeView: (_module: string, name: string) => name,
}));
jest.mock("expo-widgets", () => ({ createWidget: jest.fn() }));

interface Node {
	type: string | ((props: object) => Node);
	props: Record<string, any>;
}

function render(node: unknown) {
	const texts: string[] = [];
	const lines: { fontSize: number; maxLines: number }[] = [];
	const modifiers: Record<string, unknown>[] = [];
	(function visit(child: unknown) {
		if (Array.isArray(child)) return child.forEach(visit);
		if (!child || typeof child !== "object") return;
		const { type, props } = child as Node;
		if (typeof type === "function") return visit(type(props));
		modifiers.push(...(props.modifiers ?? []));
		if (type === "TextView") {
			texts.push(props.text);
			lines.push({ fontSize: props.fontSize, maxLines: props.maxLines });
		}
		visit(props.children);
	})(node);
	return { texts, lines, modifiers };
}

/** Loads a layout file, and returns what it registered along with a way to run it. */
function load(file: () => void, ...libraries: object[]) {
	jest.mocked(createWidget).mockClear();
	jest.isolateModules(file);
	const [name, layout, registered] = jest.mocked(createWidget).mock.calls[0];
	const globals = Object.assign({}, require("expo-widgets/bundle/jsx-runtime-stub"), ...libraries);
	const run = runInNewContext(`(${layout as unknown as string})`, globals);
	return {
		name,
		registered,
		render: (props: WidgetProps, environment: object = {}) => render(run(props, environment)),
	};
}

const loadIos = () =>
	load(
		() => require("@/widget/next-launch.ios"),
		require("@expo/ui/swift-ui"),
		require("@expo/ui/swift-ui/modifiers"),
	);
const loadAndroid = () =>
	load(
		() => require("@/widget/next-launch.android"),
		require("@expo/ui/jetpack-compose"),
		require("@expo/ui/jetpack-compose/modifiers"),
	);

const liftoff: WidgetProps = {
	title: "Crew-12",
	subtitle: "Falcon 9 · SpaceX",
	label: "",
	date: "Sat, Jan 9",
	time: "6:30 PM CST",
	url: "spacebits://launches/00000000-0000-4000-8000-000000000001",
	footer: "Data by The Space Devs",
};
const opening: WidgetProps = { ...liftoff, label: "Go for launch" };
const credit = "Data by The Space Devs";
const shown = (...lines: string[]) => [...lines, credit];

describe("the iOS layout", () => {
	const small = { widgetFamily: "systemSmall", widgetContentMargins: {} };
	const medium = { widgetFamily: "systemMedium", widgetContentMargins: {} };

	it("is registered under the configured name, with something to show before any data", () => {
		const widget = loadIos();

		expect(widget.name).toBe("NextLaunch");
		expect(widget.registered).toEqual(initialProps);
		expect(widget.render(initialProps, small).texts).toEqual(shown(initialProps.title, initialProps.date));
	});

	it("leaves the vehicle out of the small size", () => {
		const widget = loadIos();

		expect(widget.render(liftoff, small).texts).toEqual(shown("Crew-12", "Sat, Jan 9", "6:30 PM CST"));
		expect(widget.render(opening, medium).texts).toEqual(
			shown("Crew-12", "Falcon 9 · SpaceX", "Go for launch", "Sat, Jan 9", "6:30 PM CST"),
		);
	});

	it("credits the old source for a widget written before the upgrade", () => {
		const { footer: _, ...old } = liftoff;

		expect(
			loadIos()
				.render(old as WidgetProps, medium)
				.texts.at(-1),
		).toBe("Data by RocketLaunch.Live");
		expect(
			loadAndroid()
				.render(old as WidgetProps)
				.texts.at(-1),
		).toBe("Data by RocketLaunch.Live");
	});

	it("scales its text with the person's text size", () => {
		const { modifiers } = loadIos().render(opening, medium);
		const fonts = modifiers.filter((modifier) => modifier.$type === "font");

		expect(fonts).toHaveLength(6);
		for (const font of fonts) expect(font).toHaveProperty("textStyle");
	});

	it("opens the launch on a tap, and sets a container background", () => {
		const { modifiers } = loadIos().render(liftoff, medium);

		expect(modifiers).toContainEqual({ $type: "widgetURL", url: liftoff.url });
		expect(modifiers).toContainEqual(expect.objectContaining({ $type: "containerBackground" }));
		expect(modifiers).not.toContainEqual(expect.objectContaining({ $type: "background" }));
	});

	it("draws its own margins and background before iOS 17", () => {
		const { modifiers } = loadIos().render(liftoff, { widgetFamily: "systemSmall" });

		expect(modifiers).toContainEqual(expect.objectContaining({ $type: "padding", all: 16 }));
		expect(modifiers).toContainEqual(expect.objectContaining({ $type: "background" }));
	});
});

describe("the Android layout", () => {
	it("is registered under the configured name, with something to show before any data", () => {
		const widget = loadAndroid();

		expect(widget.name).toBe("NextLaunch");
		expect(widget.registered).toEqual(initialProps);
		expect(widget.render(initialProps).texts).toEqual(shown(initialProps.title, initialProps.date));
	});

	it("shows the whole launch and opens it on a tap", () => {
		const { texts, modifiers } = loadAndroid().render(opening);

		expect(texts).toEqual(shown("Crew-12", "Falcon 9 · SpaceX", "Go for launch", "Sat, Jan 9", "6:30 PM CST"));
		expect(modifiers).toContainEqual({ $type: "openURL", url: liftoff.url });
	});

	it("fits the smallest height it can be given, with every line in use", () => {
		const [, plugin] = app.expo.plugins.find((entry) => entry[0] === "expo-widgets") as [
			string,
			{ widgets: { android: { minHeight: number } }[] },
		];
		const widget = loadAndroid();

		for (const props of [opening, initialProps]) {
			const { lines, modifiers } = widget.render(props);
			const margins = modifiers.find((modifier) => modifier.$type === "padding")!;
			// Android makes a line of text about a third taller than its font size.
			const height = lines.reduce(
				(sum, { fontSize, maxLines }) => sum + Math.ceil((fontSize * 4) / 3) * maxLines,
				Number(margins.top) + Number(margins.bottom),
			);
			expect(height).toBeLessThanOrEqual(plugin.widgets[0].android.minHeight);
		}
	});
});
