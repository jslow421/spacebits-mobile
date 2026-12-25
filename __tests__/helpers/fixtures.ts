import type { Launch } from "@/api/models";
import type { Geomagnetic, KpPeriod, WeatherFeed } from "@/lib/space-weather";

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

export const kpPeriod = (
	startsAtUtc: string,
	kp: number,
	kind: KpPeriod["kind"] = "predicted",
	noaaScale: KpPeriod["noaaScale"] = null,
): KpPeriod => ({ startsAtUtc, kp, kind, noaaScale });

/** Three-hour periods of the same activity, from `from` onwards. */
export function kpSeries(from: string, count: number, kp = 2): KpPeriod[] {
	return Array.from({ length: count }, (_, index) =>
		kpPeriod(new Date(Date.parse(from) + index * 3 * 60 * 60_000).toISOString(), kp),
	);
}

export function makeWeather(series: KpPeriod[], overrides: Partial<Geomagnetic> = {}): WeatherFeed {
	return {
		schemaVersion: 1,
		geomagnetic: {
			sourceUrl: "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json",
			// The server sends more decimal places than a millisecond has.
			fetchedAtUtc: "2026-12-18T11:55:00.123456789Z",
			expiresAtUtc: "2099-01-01T00:00:00Z",
			periodHours: 3,
			series,
			...overrides,
		},
	};
}

/** What `/deep-space` sends, with Voyager 1's estimate changed or replaced. */
export function makeDeepSpace(estimate: object | null = {}) {
	return {
		schemaVersion: 1,
		source: { name: "NASA/JPL Horizons", url: "https://ssd.jpl.nasa.gov/horizons/" },
		spacecraft: [
			{
				id: "voyager-1",
				horizonsId: -31,
				estimate: estimate && {
					asOfUtc: "2026-12-25T00:00:00Z",
					fetchedAtUtc: "2026-12-25T01:34:59.634769271Z",
					distanceAu: 173.510041219107,
					oneWayLightTimeSeconds: 86582.340612,
					sunRelativeSpeedKmS: 16.9175186,
					trajectoryRevisedOn: "2022-08-19",
					...estimate,
				},
			},
			{ id: "voyager-2", horizonsId: -32, estimate: null },
		],
	};
}
