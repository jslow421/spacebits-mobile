import { extractExpoPathFromURL } from "expo-router/build/fork/extractPathFromURL";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Share } from "react-native";

import { launchesFeed } from "@/api/feeds";

import { confirmed, jsonResponse, makeLaunch, precision, schedule, status, uuid } from "./helpers/fixtures";

const time = "2099-01-05T12:00:00Z";
const crew = makeLaunch({ id: uuid(1), name: "Crew-12", ...confirmed(time) });
const launches = [
	crew,
	makeLaunch({ id: uuid(2), name: "Transporter-20", net: "2099-01-31T00:00:00Z", net_precision: precision.quarter1 }),
];

const respondWith = (rows: unknown[]) => {
	globalThis.fetch = jest.fn(async () => jsonResponse(schedule(rows)));
};

// The feed is shared between tests, so move past its stale time to make each one load afresh.
let clock = Date.now();

beforeEach(() => {
	clock += 60 * 60_000;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
	respondWith(launches);
});

afterEach(() => jest.restoreAllMocks());

describe("launches screen", () => {
	it("features the next launch and lists the rest", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Next launch")).toBeOnTheScreen();
		expect(screen.getByText("Crew-12")).toBeOnTheScreen();
		expect(screen.getByText("Transporter-20")).toBeOnTheScreen();
		expect(screen.getByText("Q1 2099")).toBeOnTheScreen();
		expect(screen.getByText("To be determined")).toBeOnTheScreen();
		expect(screen.getByText("Go for launch")).toBeOnTheScreen();
		expect(screen.getByLabelText(/^Launches in \d+ days/)).toBeOnTheScreen();
		expect(screen.getByRole("link", { name: "Data from The Space Devs" })).toBeOnTheScreen();
		expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
	});

	it("opens a launch when it is pressed", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });

		await fireEvent.press(await screen.findByText("Transporter-20"));

		expect(await screen.findByText("Share launch")).toBeOnTheScreen();
		expect(screen.getByText("Q1 2099, time TBD")).toBeOnTheScreen();
	});
});

describe("a launch without a confirmed time", () => {
	const held = makeLaunch({
		id: uuid(1),
		name: "Crew-12",
		status: status.hold,
		net_precision: precision.minute,
		net: "2099-01-05T12:00:00Z",
		window_start: "2099-01-05T12:00:00Z",
	});

	it("is shown by its date and status, with no time or countdown", async () => {
		respondWith([held]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Mon, Jan 5 UTC · Time TBD")).toBeOnTheScreen();
		expect(screen.getByText("On hold")).toBeOnTheScreen();
		expect(screen.queryByRole("timer")).not.toBeOnTheScreen();
	});

	it("is listed with its month alone", async () => {
		respondWith([crew, makeLaunch({ id: uuid(2), name: "Europa", net: "2099-03-31T00:00:00Z" })]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Mar 2099")).toBeOnTheScreen();
		expect(screen.getByText("Time TBD")).toBeOnTheScreen();
		expect(screen.queryByText(/Mar 3[01]/)).not.toBeOnTheScreen();
	});

	it("says as much on its own screen", async () => {
		respondWith([{ ...held, probability: 0, weather_concerns: "High winds" }]);

		await renderRouter("./src/app", { initialUrl: `/launches/${uuid(1)}` });

		expect(await screen.findByText("Mon, Jan 5, time TBD")).toBeOnTheScreen();
		expect(screen.getByText("Date in UTC")).toBeOnTheScreen();
		expect(screen.getByText("On hold")).toBeOnTheScreen();
		expect(screen.queryByRole("timer")).not.toBeOnTheScreen();
		for (const label of ["Window opens", "Launch window", "Launch probability", "Weather concerns"]) {
			expect(screen.queryByText(label)).not.toBeOnTheScreen();
		}
	});
});

describe("an open screen", () => {
	it("refreshes the schedule once it goes stale", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });
		expect(await screen.findByText("Crew-12")).toBeOnTheScreen();

		respondWith([makeLaunch({ name: "Crew-13" })]);
		// renderRouter uses fake timers, so this moves the clock as well as firing the interval.
		await act(() => jest.advanceTimersByTimeAsync(6 * 60_000));

		expect(screen.getByText("Crew-13")).toBeOnTheScreen();
	});
});

describe("launch screen", () => {
	const open = async (row: object = {}, id = uuid(1)) => {
		respondWith([{ ...crew, ...row }]);
		await renderRouter("./src/app", { initialUrl: `/launches/${id}` });
	};

	it("shows the details of a launch opened from a link", async () => {
		await open({
			orbit: "Low Earth Orbit",
			probability: 0,
			weather_concerns: "Thick cloud",
			window_start: time,
			window_end: "2099-01-05T16:00:00Z",
		});

		expect(await screen.findByText("Launch site")).toBeOnTheScreen();
		expect(screen.getByText("SLC-40, Cape Canaveral SFS, FL, USA")).toBeOnTheScreen();
		expect(screen.getByText("A Falcon 9 will launch Starlink satellites.")).toBeOnTheScreen();
		expect(screen.getByLabelText(/^Launches in \d+ days/)).toBeOnTheScreen();
		expect(screen.getByText("Window opens")).toBeOnTheScreen();
		expect(screen.getByText("Window closes")).toBeOnTheScreen();
		expect(screen.getByText("Launch probability")).toBeOnTheScreen();
		expect(screen.getByText("0%")).toBeOnTheScreen();
		expect(screen.getByText("Thick cloud")).toBeOnTheScreen();
		expect(screen.getByText("Low Earth Orbit")).toBeOnTheScreen();
		expect(screen.queryByText("Weather at the pad")).not.toBeOnTheScreen();
		expect(screen.getByRole("link", { name: "Data from The Space Devs" })).toBeOnTheScreen();
	});

	it("leaves out what is missing", async () => {
		await open();

		await screen.findByText("Share launch");
		for (const label of ["Window opens", "Launch window", "Launch probability", "Weather concerns", "Orbit"]) {
			expect(screen.queryByText(label)).not.toBeOnTheScreen();
		}
	});

	it("shows equal window bounds as an instant", async () => {
		await open({ window_start: time, window_end: time });

		expect(await screen.findByText("Instantaneous")).toBeOnTheScreen();
		expect(screen.queryByText("Window opens")).not.toBeOnTheScreen();
		expect(screen.queryByText("Window closes")).not.toBeOnTheScreen();
	});

	it("shares a link by UUID", async () => {
		const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
		await open();

		await fireEvent.press(await screen.findByText("Share launch"));

		expect(share).toHaveBeenCalledWith(
			expect.objectContaining({
				message: `Crew-12: https://www.spacebits.net/upcominglaunches#launch-${uuid(1)}`,
			}),
		);
	});

	it("opens from an app link", async () => {
		respondWith(launches);
		const url = `spacebits://launches/${uuid(2)}`;

		const app = await renderRouter("./src/app", { initialUrl: `/${extractExpoPathFromURL([], url)}` });

		expect(await screen.findByText("Share launch")).toBeOnTheScreen();
		expect(app.getPathname()).toBe(`/launches/${uuid(2)}`);
		expect(screen.getByText("Q1 2099, time TBD")).toBeOnTheScreen();
	});

	it("says nothing about the outcome once the time has passed", async () => {
		// The schedule stops confirming a time once it has gone by.
		await open({ ...confirmed("2020-01-05T12:00:00Z"), liftoff_at: null });

		expect(await screen.findByText(/^The scheduled time has passed/)).toBeOnTheScreen();
		expect(screen.queryByRole("timer")).not.toBeOnTheScreen();
		expect(screen.queryByRole("switch")).not.toBeOnTheScreen();
	});

	it.each(["12", "not-a-launch"])("says a link to %s has expired", async (id) => {
		await open({}, id);

		expect(await screen.findByText("This link has expired")).toBeOnTheScreen();
		expect(screen.getByText("Upcoming launches")).toBeOnTheScreen();
	});

	it("does not call a launch removed when the schedule can't be refreshed", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		await open({}, uuid(999));
		expect(await screen.findByText("This launch is no longer on the schedule.")).toBeOnTheScreen();

		let fail = () => {};
		globalThis.fetch = jest.fn(
			() => new Promise<Response>((_, reject) => (fail = () => reject(new Error("offline")))),
		);
		await act(() => void launchesFeed.refresh());
		expect(screen.getByLabelText("Loading the launch")).toBeOnTheScreen();

		await act(async () => fail());
		expect(screen.getByText("This launch isn’t in the last update.")).toBeOnTheScreen();
		expect(screen.queryByText("This launch is no longer on the schedule.")).not.toBeOnTheScreen();
	});

	it("says when a launch has left the schedule", async () => {
		await open({}, uuid(999));

		expect(await screen.findByText("This launch is no longer on the schedule.")).toBeOnTheScreen();
	});
});

describe("an empty schedule", () => {
	it("is said to be empty rather than unavailable", async () => {
		respondWith([]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("No launches are scheduled right now.")).toBeOnTheScreen();
		expect(screen.queryByText(/unavailable|offline/)).not.toBeOnTheScreen();
	});
});

describe("a long schedule", () => {
	it("lists 25", async () => {
		respondWith(Array.from({ length: 27 }, (_, i) => makeLaunch({ id: uuid(i + 1), name: `Flight ${i + 1}.` })));

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findAllByText(/^Flight \d+\.$/)).toHaveLength(25);
	});
});
