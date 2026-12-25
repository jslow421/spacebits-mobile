import { fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { jsonResponse, makeLaunch } from "./helpers/fixtures";

describe("launches screen without a connection", () => {
	it("explains the failure and loads on retry", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => {});
		// Native tabs mount every tab, so answer by path rather than by call order.
		let online = false;
		globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
			if (!String(url).endsWith("/upcomingLaunches"))
				return jsonResponse({ data: { near_earth_objects: [] }, people: [] });
			if (!online) throw new Error("offline");
			return jsonResponse({ launches: { result: [makeLaunch({ name: "Crew-12" })] } });
		});

		await renderRouter("./src/app", { initialUrl: "/launches" });
		expect(await screen.findByText("The launch schedule is unavailable right now.")).toBeOnTheScreen();

		online = true;
		await fireEvent.press(screen.getByText("Try again"));
		expect(await screen.findByText("Crew-12")).toBeOnTheScreen();
	});
});
