/**
 * @jest-environment ./__tests__/helpers/time-zone-environment.js
 * @time-zone America/Chicago
 */
import { getLocalNight } from "@/lib/night";
import { availableProduct, describeKp, formatKp, getNightOutlook, isWeatherFeed } from "@/lib/space-weather";

import { kpPeriod, kpSeries, makeWeather } from "./helpers/fixtures";

const hour = 60 * 60_000;
const at = (time: string) => Date.parse(time);
const iso = (time: number) => new Date(time).toISOString();
/** 18:00 on December 18 to 06:00 on December 19, in Chicago. */
const night = getLocalNight(at("2026-12-19T02:00:00Z"));

describe("isWeatherFeed", () => {
	const weather = makeWeather([kpPeriod("2026-12-19T00:00:00Z", 2)]);
	const geomagnetic = weather.geomagnetic!;

	it("accepts a forecast, or its absence, and ignores the aurora map", () => {
		expect(isWeatherFeed(weather)).toBe(true);
		expect(isWeatherFeed({ ...weather, aurora: { grid: "not read" } })).toBe(true);
		expect(isWeatherFeed({ ...weather, geomagnetic: null })).toBe(true);
	});

	it.each([
		["nothing", undefined],
		["an error message", { message: "Forbidden" }],
		["another version", { ...weather, schemaVersion: 2 }],
		["a missing product", { schemaVersion: 1 }],
		["an impossible date", { ...weather, geomagnetic: { ...geomagnetic, expiresAtUtc: "2026-02-31T07:00:00Z" } }],
		["an empty series", { ...weather, geomagnetic: { ...geomagnetic, series: [] } }],
		[
			"overlapping periods",
			makeWeather([kpPeriod("2026-12-19T03:00:00Z", 2), kpPeriod("2026-12-19T00:00:00Z", 2)]),
		],
		["a negative Kp", makeWeather([kpPeriod("2026-12-19T00:00:00Z", -1)])],
		["a storm scale of G0", makeWeather([kpPeriod("2026-12-19T00:00:00Z", 1, "predicted", "G0" as never)])],
	])("rejects %s", (_, data) => {
		expect(isWeatherFeed(data)).toBe(false);
	});
});

it("drops a product from the moment it expires", () => {
	const { geomagnetic } = makeWeather(kpSeries("2026-12-19T00:00:00Z", 1), {
		expiresAtUtc: "2026-12-19T01:00:00Z",
	});

	expect(availableProduct(geomagnetic, at("2026-12-19T00:59:59Z"))).toBe(geomagnetic);
	expect(availableProduct(geomagnetic, at("2026-12-19T01:00:00Z"))).toBeUndefined();
	expect(availableProduct(null, 0)).toBeUndefined();
});

describe("getLocalNight", () => {
	it("runs from 18:00 to 06:00, and before 06:00 is still the night that began the evening before", () => {
		expect([iso(night.start), iso(night.end)]).toEqual(["2026-12-19T00:00:00.000Z", "2026-12-19T12:00:00.000Z"]);
		expect(getLocalNight(at("2026-12-18T12:00:00Z"))).toEqual(night);
		expect(getLocalNight(night.end - 1)).toEqual(night);
		expect(getLocalNight(night.end).start).toBe(night.start + 24 * hour);
	});

	it("follows the clocks changing", () => {
		const spring = getLocalNight(at("2026-03-08T06:00:00Z"));
		const autumn = getLocalNight(at("2026-11-01T06:00:00Z"));

		expect(spring.end - spring.start).toBe(11 * hour);
		expect(autumn.end - autumn.start).toBe(13 * hour);
		expect(new Date(autumn.start).getHours()).toBe(18);
		expect(new Date(autumn.end).getHours()).toBe(6);
	});
});

describe("getNightOutlook", () => {
	const outlook = (series: ReturnType<typeof kpSeries>) => getNightOutlook(makeWeather(series).geomagnetic!, night);

	it("finds the peak of a night that is covered throughout, including periods that run past its edges", () => {
		const series = kpSeries("2026-12-18T23:00:00Z", 5);
		series[3] = kpPeriod(series[3].startsAtUtc, 6.33, "predicted", "G2");

		const { peak, coverage, windows } = outlook(series);

		expect(coverage).toBe("full");
		expect(peak).toBe(series[3]);
		expect(windows).toHaveLength(5);
		expect(windows[0].start).toBe(night.start - hour);
		expect(windows.at(-1)!.end).toBe(night.end + 2 * hour);
	});

	it("leaves gaps where there is no forecast", () => {
		const series = [kpPeriod("2026-12-19T03:00:00Z", 3, "estimated"), kpPeriod("2026-12-19T06:00:00Z", 4)];

		const { peak, coverage, windows } = outlook(series);

		expect(coverage).toBe("partial");
		expect(peak).toBe(series[1]);
		expect(windows.map(({ period }) => period?.kp)).toEqual([undefined, 3, 4, undefined]);
		expect(windows[0].start).toBe(night.start);
		expect(windows.at(-1)!.end).toBe(night.end);
	});

	it("doesn't take an observation for a forecast", () => {
		const series = [
			kpPeriod("2026-12-19T00:00:00Z", 8, "observed", "G4"),
			kpPeriod("2026-12-19T03:00:00Z", 2, "estimated"),
		];

		expect(outlook(series).peak).toBe(series[1]);
		expect(outlook(series.slice(0, 1))).toMatchObject({ peak: undefined, coverage: "unavailable" });
	});

	it("has nothing for periods wholly outside the night", () => {
		const series = [kpPeriod("2026-12-18T21:00:00Z", 7), kpPeriod("2026-12-19T12:00:00Z", 7)];

		expect(outlook(series).coverage).toBe("unavailable");
	});
});

it("describes activity by NOAA's storm scale, then by Kp", () => {
	const describe = (kp: number, scale?: "G1" | "G5") =>
		describeKp(kpPeriod("2026-12-19T00:00:00Z", kp, "predicted", scale));

	expect(describe(3.67)).toBe("Quiet geomagnetic conditions");
	expect(describe(4)).toBe("Elevated geomagnetic activity");
	expect(describe(5)).toBe("Geomagnetic storm levels");
	expect(describe(5, "G1")).toBe("Minor geomagnetic storm");
	expect(describe(9, "G5")).toBe("Extreme geomagnetic storm");
	expect(formatKp(4.666)).toBe("4.67");
});
