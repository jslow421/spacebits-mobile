import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { launchesFeed } from "@/api/feeds";

import { jsonResponse, makeLaunch } from "./helpers/fixtures";

const launches = [
	makeLaunch({ id: 1, name: "Crew-12", t0: "2099-01-05T12:00Z" }),
	makeLaunch({ id: 2, name: "Transporter-20", date_str: "Q1 2099" }),
];

const respondWith = (result: unknown[]) => {
	globalThis.fetch = jest.fn(async () => jsonResponse({ launches: { result } }));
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
	});

	it("opens a launch when it is pressed", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches" });

		await fireEvent.press(await screen.findByText("Transporter-20"));

		expect(await screen.findByText("Share launch")).toBeOnTheScreen();
		expect(screen.getByText("Q1 2099, time TBD")).toBeOnTheScreen();
	});
});

describe("featured launch without a liftoff time", () => {
	it("shows when its window opens", async () => {
		respondWith([makeLaunch({ name: "Crew-12", win_open: "2099-01-05T12:00Z" })]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText(/^Window opens .*Jan 5/)).toBeOnTheScreen();
		expect(screen.getByText("Until the launch window opens")).toBeOnTheScreen();
		expect(screen.getByLabelText(/^Launch window opens in \d+ days/)).toBeOnTheScreen();
		expect(screen.queryByLabelText(/^Launches in/)).not.toBeOnTheScreen();
	});

	it("stops counting once the window has opened", async () => {
		respondWith([makeLaunch({ name: "Crew-12", win_open: "2020-01-05T12:00Z" })]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText(/^Window opened .*Jan 5/)).toBeOnTheScreen();
		expect(screen.queryByRole("timer")).not.toBeOnTheScreen();
	});

	it("shows the vague date without a window", async () => {
		respondWith([makeLaunch({ name: "Crew-12", date_str: "Q1 2099" })]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText("Q1 2099 · Time TBD")).toBeOnTheScreen();
	});
});

describe("a listed launch without a liftoff time", () => {
	it("shows the day and time its window opens", async () => {
		respondWith([launches[0], makeLaunch({ id: 2, name: "Transporter-20", win_open: "2099-02-05T12:00Z" })]);

		await renderRouter("./src/app", { initialUrl: "/launches" });

		expect(await screen.findByText(/Feb 5/)).toBeOnTheScreen();
		expect(screen.getByText(/^Opens \d{1,2}:00\s[AP]M$/)).toBeOnTheScreen();
		expect(screen.queryByText("Time TBD")).not.toBeOnTheScreen();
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
	it("shows the details of a launch opened from a link", async () => {
		await renderRouter("./src/app", { initialUrl: "/launches/1" });

		expect(await screen.findByText("Launch site")).toBeOnTheScreen();
		expect(screen.getByText("SLC-40, Cape Canaveral SFS, Florida, USA")).toBeOnTheScreen();
		expect(screen.getByText("A Falcon 9 will launch Starlink satellites.")).toBeOnTheScreen();
		expect(screen.getByLabelText(/^Launches in \d+ days/)).toBeOnTheScreen();
	});

	it("counts down to the window opening without a liftoff time", async () => {
		respondWith([makeLaunch({ id: 1, win_open: "2099-01-05T12:00Z" })]);

		await renderRouter("./src/app", { initialUrl: "/launches/1" });

		expect(await screen.findByLabelText(/^Launch window opens in \d+ days/)).toBeOnTheScreen();
		expect(screen.getByText("Until the launch window opens")).toBeOnTheScreen();
		expect(screen.getByText("Jan, time TBD")).toBeOnTheScreen();
	});

	it("shows no countdown once the window has opened", async () => {
		respondWith([makeLaunch({ id: 1, win_open: "2020-01-05T12:00Z" })]);

		await renderRouter("./src/app", { initialUrl: "/launches/1" });

		expect(await screen.findByText("Window opens")).toBeOnTheScreen();
		expect(screen.queryByRole("timer")).not.toBeOnTheScreen();
	});

	it("omits a window that only repeats the liftoff time", async () => {
		const t0 = "2099-01-05T12:00Z";
		respondWith([makeLaunch({ id: 1, t0, win_open: t0, win_close: t0 })]);

		await renderRouter("./src/app", { initialUrl: "/launches/1" });

		expect(await screen.findByText("Liftoff")).toBeOnTheScreen();
		expect(screen.queryByText("Window opens")).not.toBeOnTheScreen();
		expect(screen.queryByText("Window closes")).not.toBeOnTheScreen();
	});

	it("does not call a launch removed when the schedule can't be refreshed", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		await renderRouter("./src/app", { initialUrl: "/launches/999" });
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
		await renderRouter("./src/app", { initialUrl: "/launches/999" });

		expect(await screen.findByText("This launch is no longer on the schedule.")).toBeOnTheScreen();
	});
});
