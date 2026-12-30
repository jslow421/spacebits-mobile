import type { Launch, LaunchesResponse, LegacyLaunch } from "@/api/models";
import type { Geomagnetic, KpPeriod, WeatherFeed } from "@/lib/space-weather";

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const status = {
	go: { id: 1, name: "Go for Launch", abbrev: "Go" },
	tbd: { id: 2, name: "To Be Determined", abbrev: "TBD" },
	hold: { id: 5, name: "On Hold", abbrev: "Hold" },
	tbc: { id: 8, name: "To Be Confirmed", abbrev: "TBC" },
};

export const precision = {
	minute: { id: 1, name: "Minute", abbrev: "MIN" },
	day: { id: 5, name: "Day", abbrev: "DAY" },
	month: { id: 7, name: "Month", abbrev: "M" },
	quarter1: { id: 8, name: "Quarter 1", abbrev: "Q1" },
};

/** What a row says of a launch whose liftoff time is confirmed. */
export const confirmed = (time: string) => ({
	status: status.go,
	net_precision: precision.minute,
	net: time,
	liftoff_at: time,
});

/** A launch with only a month estimate, unless told otherwise. */
export function makeLaunch(overrides: Partial<Launch> = {}): Launch {
	return {
		id: uuid(1),
		name: "Starlink Group 12-1",
		mission: null,
		provider: "SpaceX",
		vehicle: "Falcon 9",
		pad: "SLC-40",
		location: "Cape Canaveral SFS, FL, USA",
		orbit: null,
		mission_description: "A Falcon 9 will launch Starlink satellites.",
		status: status.tbd,
		net_precision: precision.month,
		net: "2099-01-31T00:00:00Z",
		liftoff_at: null,
		window_start: null,
		window_end: null,
		probability: null,
		weather_concerns: null,
		...overrides,
	};
}

/** What `/upcoming-launches` sends, collected a moment ago unless told otherwise. */
export function schedule(launches: unknown[], updatedAt = new Date(Date.now()).toISOString()): LaunchesResponse {
	return { updated_at: updatedAt, launches: launches as Launch[] };
}

/** A launch from the old `/upcomingLaunches`. */
export function makeLegacyLaunch(overrides: Partial<LegacyLaunch> = {}): LegacyLaunch {
	return {
		id: 1,
		name: "Crew-12",
		provider: { name: "SpaceX" },
		t0: null,
		win_open: null,
		sort_date: null,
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
