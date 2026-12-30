// In its own file so that the app starts with no trajectory loaded, as it does on a phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { issFeed } from "@/api/feeds";
import { restartIss } from "@/iss/store";
import { timeSegments, utcMillis } from "@/lib/iss/feed";
import { searchPasses, type VisiblePass } from "@/lib/iss/passes";

import { jsonResponse, schedule } from "./helpers/fixtures";
import { chicago, end, feed, start } from "./helpers/iss";
import * as notifications from "./helpers/notifications-mock";

const { system } = notifications;
const patience = { timeout: 5_000 };
const hour = 60 * 60_000;

let passes: VisiblePass[];
let server: () => Promise<Response>;

const save = (generatedAt?: number) =>
	AsyncStorage.setItem(
		"spacebits.iss-passes",
		JSON.stringify({
			place: chicago,
			alertsOn: false,
			forecast: generatedAt !== undefined && {
				place: chicago,
				passes,
				trajectory: { generatedAt, validFrom: start, validUntil: end },
				loadedAt: start,
			},
		}),
	);
const open = () => renderRouter("./src/app", { initialUrl: "/iss" });

beforeAll(async () => {
	passes = await searchPasses(timeSegments(feed), chicago, start);
});

beforeEach(async () => {
	jest.spyOn(Date, "now").mockReturnValue(start + hour);
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "log").mockImplementation(() => {});
	globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
		String(url).endsWith("/iss") ? server() : jsonResponse({ ...schedule([]), people: [] }),
	);
	restartIss();
	await AsyncStorage.clear();
	system.reset();
});

afterEach(() => jest.restoreAllMocks());

it("is loading until the trajectory arrives, then calculating", async () => {
	let arrive = () => {};
	const response = new Promise<Response>((resolve) => (arrive = () => resolve(jsonResponse(feed))));
	server = () => response;
	await save();
	await open();
	expect(await screen.findByLabelText("Loading the ISS trajectory")).toBeOnTheScreen();

	await act(async () => arrive());

	expect(await screen.findByLabelText("Calculating passes")).toBeOnTheScreen();
	expect(await screen.findAllByText("Disappears", {}, patience)).toHaveLength(2);
	expect(screen.queryByText("Calculating passes…")).not.toBeOnTheScreen();
});

/** As after a download that failed, with nothing from before. */
const offline = () => jest.spyOn(issFeed, "getState").mockReturnValue(failed);
const failed = { isLoading: false, failed: true };

it("says when the trajectory can't be loaded and nothing is saved for the place", async () => {
	offline();
	await save();

	await open();

	expect(await screen.findByText("The ISS trajectory is unavailable right now.")).toBeOnTheScreen();
	expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
	expect(screen.getByRole("button", { name: "Change place" })).toBeOnTheScreen();
});

it("shows saved passes without the trajectory, and warns that theirs is old", async () => {
	offline();
	await save(utcMillis(feed.sourceGeneratedAtUtc) - 9 * 24 * hour);

	await open();

	expect(await screen.findAllByText("Disappears")).toHaveLength(2);
	expect(screen.getByText(/^Older NASA trajectory, 8 days old/)).toBeOnTheScreen();
	expect(await screen.findByText("Couldn’t refresh the ISS trajectory. Showing the last update.")).toBeOnTheScreen();
});

/** As a tapped alert opens it. */
const openGuide = () =>
	renderRouter("./src/app", { initialUrl: `/iss/guide?start=${Math.round(passes[1].start.time)}` });

it("has the guide calculate the passes when none are saved", async () => {
	server = async () => jsonResponse(feed);
	await save();

	await openGuide();

	expect(await screen.findByLabelText("Calculating passes")).toBeOnTheScreen();
	expect(await screen.findByText(/^Appears in/, {}, patience)).toBeOnTheScreen();
});

it("says in the guide when there is neither a trajectory nor a saved pass, and can try again", async () => {
	offline();
	const refresh = jest.spyOn(issFeed, "refresh").mockResolvedValue();
	await save();

	await openGuide();
	await fireEvent.press(await screen.findByRole("button", { name: "Try again" }));

	expect(screen.getByText("The ISS trajectory is unavailable right now.")).toBeOnTheScreen();
	expect(refresh).toHaveBeenCalled();
});

it("guides by the saved pass without the trajectory", async () => {
	offline();
	await save(utcMillis(feed.sourceGeneratedAtUtc));

	await openGuide();

	expect(await screen.findByText("Where it appears")).toBeOnTheScreen();
	expect(screen.queryByText(/^Older NASA trajectory/)).not.toBeOnTheScreen();
});

it("warns in the guide, as the list does, that the trajectory is old", async () => {
	offline();
	await save(utcMillis(feed.sourceGeneratedAtUtc) - 9 * 24 * hour);

	await openGuide();

	expect(await screen.findByText("Where it appears")).toBeOnTheScreen();
	expect(screen.getByText(/^Older NASA trajectory, 8 days old/)).toBeOnTheScreen();
});
