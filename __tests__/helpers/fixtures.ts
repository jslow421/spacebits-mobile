import type { Launch } from "@/api/models";

export function makeLaunch(overrides: Partial<Launch> = {}): Launch {
	return {
		id: 1,
		name: "Starlink Group 12-1",
		provider: { name: "SpaceX" },
		vehicle: { name: "Falcon 9" },
		pad: { name: "SLC-40", location: { name: "Cape Canaveral SFS", state_name: "Florida", country: "USA" } },
		missions: [],
		launch_description: "A Falcon 9 will launch Starlink satellites.",
		mission_description: null,
		t0: null,
		win_open: null,
		win_close: null,
		sort_date: null,
		date_str: "Jan",
		weather_condition: null,
		weather_temp: null,
		weather_wind_mph: null,
		...overrides,
	};
}

export function jsonResponse(body: unknown, status = 200): Response {
	return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}
