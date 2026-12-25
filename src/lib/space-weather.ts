// The geomagnetic half of the /space-weather response, and the same outlook that the website works out from it.
// The response also carries an aurora map, which the app doesn't read.

import type { Night } from "./night";

const hour = 60 * 60_000;

export interface KpPeriod {
	startsAtUtc: string;
	kp: number;
	kind: "observed" | "estimated" | "predicted";
	noaaScale: "G1" | "G2" | "G3" | "G4" | "G5" | null;
}

export interface Geomagnetic {
	sourceUrl: string;
	fetchedAtUtc: string;
	expiresAtUtc: string;
	periodHours: 3;
	series: KpPeriod[];
}

export interface WeatherFeed {
	schemaVersion: 1;
	geomagnetic: Geomagnetic | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** To the second. Not every JavaScript engine parses the long fractions that the feed sends. */
const utcMillis = (timestamp: string) => Date.parse(`${timestamp.slice(0, 19)}Z`);

function isTimestamp(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(value)) {
		return false;
	}
	const time = utcMillis(value);
	return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19);
}

function isKpPeriod(value: unknown): value is KpPeriod {
	return (
		isRecord(value) &&
		isTimestamp(value.startsAtUtc) &&
		typeof value.kp === "number" &&
		value.kp >= 0 &&
		value.kp <= 9 &&
		(value.kind === "observed" || value.kind === "estimated" || value.kind === "predicted") &&
		(value.noaaScale === null || (typeof value.noaaScale === "string" && /^G[1-5]$/.test(value.noaaScale)))
	);
}

function isGeomagnetic(value: unknown): value is Geomagnetic {
	if (
		!isRecord(value) ||
		typeof value.sourceUrl !== "string" ||
		!isTimestamp(value.fetchedAtUtc) ||
		!isTimestamp(value.expiresAtUtc) ||
		value.periodHours !== 3 ||
		!Array.isArray(value.series) ||
		value.series.length === 0
	) {
		return false;
	}

	let nextStart = -Infinity;
	for (const period of value.series as unknown[]) {
		if (!isKpPeriod(period)) return false;
		const start = utcMillis(period.startsAtUtc);
		if (start < nextStart) return false;
		nextStart = start + 3 * hour;
	}
	return true;
}

export function isWeatherFeed(data: unknown): data is WeatherFeed {
	return isRecord(data) && data.schemaVersion === 1 && (data.geomagnetic === null || isGeomagnetic(data.geomagnetic));
}

/** The product, unless it has expired. */
export function availableProduct(product: Geomagnetic | null | undefined, now: number): Geomagnetic | undefined {
	return product && now < utcMillis(product.expiresAtUtc) ? product : undefined;
}

export const kpKindLabels = {
	observed: "Observed",
	estimated: "Estimated",
	predicted: "Predicted",
} as const;

const kpFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const formatKp = (kp: number) => kpFormat.format(kp);

export function describeKp({ kp, noaaScale }: KpPeriod): string {
	if (noaaScale) {
		const severity = { G1: "Minor", G2: "Moderate", G3: "Strong", G4: "Severe", G5: "Extreme" };
		return `${severity[noaaScale]} geomagnetic storm`;
	}
	if (kp >= 5) return "Geomagnetic storm levels";
	if (kp >= 4) return "Elevated geomagnetic activity";
	return "Quiet geomagnetic conditions";
}

/** A stretch of the night, with the forecast for it if there is one. */
export type OutlookWindow = Night & { period?: KpPeriod };

/** What NOAA forecasts for a night. Periods already observed are no longer a forecast, and leave a gap. */
export function getNightOutlook(geomagnetic: Geomagnetic, night: Night) {
	const windows: OutlookWindow[] = [];
	let coveredUntil = night.start;
	let peak: KpPeriod | undefined;

	for (const period of geomagnetic.series) {
		if (period.kind === "observed") continue;
		const start = utcMillis(period.startsAtUtc);
		const end = start + geomagnetic.periodHours * hour;
		if (start >= night.end) break;
		if (end <= night.start) continue;

		if (start > coveredUntil) windows.push({ start: coveredUntil, end: start });
		windows.push({ start, end, period });
		coveredUntil = end;
		if (!peak || period.kp > peak.kp) peak = period;
	}

	if (coveredUntil < night.end) windows.push({ start: coveredUntil, end: night.end });
	const coverage = !peak ? "unavailable" : windows.some(({ period }) => !period) ? "partial" : "full";

	return { windows, peak, coverage } as const;
}
