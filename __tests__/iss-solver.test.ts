// The web app's solver tests, against the same NASA trajectory and independent Astropy reference.
import {
	compass,
	day,
	formatDuration,
	formatLocalTime,
	isIssFeed,
	isOlderTrajectory,
	segmentAt,
	timeSegments,
	utcMillis,
} from "@/lib/iss/feed";
import { locationError, parseCoordinates } from "@/lib/iss/location";
import { earthFrame, interpolate, isSunlit, observe, sunPosition, type Position } from "@/lib/iss/orbit";
import { minimumElevation, searchPasses, twilightElevation } from "@/lib/iss/passes";

import { chicago, end, feed, reference, start } from "./helpers/iss";

const segments = timeSegments(feed);

function close(actual: number, expected: number, tolerance: number) {
	expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

/** WGS84 latitude, longitude and height, for comparing with the reference. The app has no use for them. */
function groundPoint([x, y, z]: Position) {
	const radius = 6378.137;
	const eccentricitySquared = (1 / 298.257223563) * (2 - 1 / 298.257223563);
	const horizontal = Math.hypot(x, y);
	let latitude = Math.atan2(z, horizontal * (1 - eccentricitySquared));
	for (let i = 0; i < 5; i++) {
		const sin = Math.sin(latitude);
		const normal = radius / Math.sqrt(1 - eccentricitySquared * sin * sin);
		latitude = Math.atan2(z + normal * eccentricitySquared * sin, horizontal);
	}
	const sin = Math.sin(latitude);
	return {
		latitude: (latitude * 180) / Math.PI,
		longitude: (Math.atan2(y, x) * 180) / Math.PI,
		altitudeKm: horizontal * Math.cos(latitude) + z * sin - radius * Math.sqrt(1 - eccentricitySquared * sin * sin),
	};
}

it("accepts NASA v1 data and rejects invalid frame, time, overlap and samples", () => {
	expect(isIssFeed(feed)).toBe(true);
	for (const malformed of [
		undefined,
		null,
		{ ...feed, schemaVersion: 2 },
		{ ...feed, referenceFrame: "TEME" },
		{ ...feed, validFromUtc: "2026-12-32T00:00:00Z" },
		{ ...feed, fetchedAtUtc: "2026-12-18T12:00:00Z" },
	]) {
		expect(isIssFeed(malformed)).toBe(false);
	}
	const patches: ((vectors: any[], segment: any) => void)[] = [
		(_, segment) => (segment.validFromUtc = "2026-12-18T11:59:00.000Z"),
		(vectors) => (vectors[1][0] = Infinity),
		(vectors) => (vectors[1][0] = 241),
		(vectors) => (vectors[1][0] = 0),
		(vectors) => (vectors[1][1] = null),
		(vectors) => (vectors[1][4] = 7000),
	];
	for (const patch of patches) {
		const malformed = JSON.parse(JSON.stringify(feed));
		patch(malformed.segments[0].vectors, malformed.segments[0]);
		expect(isIssFeed(malformed)).toBe(false);
	}
	expect(isIssFeed({ ...feed, segments: [feed.segments[0], ...feed.segments] })).toBe(false);
});

it("interpolates across unequal fractional sample offsets with endpoint velocities", () => {
	const epoch = utcMillis("2026-12-18T12:00:00.1255Z");
	expect(epoch - start).toBe(125.5);
	const segment = {
		epoch,
		from: epoch + 100,
		until: epoch + 5500,
		vectors: [
			[0, 0, 0, 0, 0, 1, 2],
			[1.5, 3.375, 1.5, 3, 6.75, 1, 2],
			[6, 216, 6, 12, 108, 1, 2],
		] as [number, number, number, number, number, number, number][],
	};
	expect(interpolate(segment, epoch + 1500)).toEqual([3.375, 1.5, 3]);
	const result = interpolate(segment, epoch + 3000)!;
	for (const [axis, expected] of [27, 3, 6].entries()) close(result[axis], expected, 1e-10);
	expect(interpolate(segment, epoch + 99)).toBeUndefined();
	expect(interpolate(segment, epoch + 5501)).toBeUndefined();
	expect(interpolate(segment, epoch + 5500)![1]).toBe(5.5);
});

it("prefers the later segment at a shared boundary, and ages a trajectory after four days", () => {
	expect(segmentAt(segments, start - 1)).toBeUndefined();
	expect(segmentAt(segments, segments[0].until + 1)).toBeUndefined();
	expect(segmentAt(segments, end + 1)).toBeUndefined();
	expect(segmentAt(segments, end)).toBe(segments.at(-1));
	const second = { ...segments[1], from: segments[0].until };
	expect(segmentAt([segments[0], second], second.from)).toBe(second);
	const generated = utcMillis(feed.sourceGeneratedAtUtc);
	expect(isOlderTrajectory(generated, generated + 4 * day)).toBe(false);
	expect(isOlderTrajectory(generated, generated + 4 * day + 1)).toBe(true);
});

it("agrees with the independent Astropy Earth-fixed NASA OEM ground positions", () => {
	for (const expected of reference.ground) {
		const time = Date.parse(expected.time);
		const result = groundPoint(earthFrame(time)(interpolate(segmentAt(segments, time)!, time)!));
		close(result.latitude, expected.latitude, 0.005);
		close(result.longitude, expected.longitude, 0.005);
		close(result.altitudeKm, expected.altitudeKm, 0.01);
	}
});

it.each(["chicago", "sydney"] as const)(
	"agrees with Astropy/SciPy on the visible portions of NASA OEM passes over %s",
	async (site) => {
		const { location, passes: expected } = reference[site];
		const actual = await searchPasses(segments, location, start);
		expect(actual).toHaveLength(expected.length);
		for (const [index, pass] of actual.entries()) {
			for (const phase of ["start", "peak", "end"] as const) {
				close(pass[phase].time, Date.parse(expected[index][phase].time), 4000);
				close(pass[phase].elevation, expected[index][phase].elevation, 0.35);
				const azimuthError = ((pass[phase].azimuth - expected[index][phase].azimuth + 540) % 360) - 180;
				close(azimuthError, 0, 1.25);
			}
		}
	},
);

it("excludes independently identified daylight and umbra passes above 10 degrees", async () => {
	const { location, daylight, shadow } = reference.chicago;
	const look = observe(location);
	for (const [stamps, visibleSun] of [
		[daylight, true],
		[shadow, false],
	] as const) {
		for (const stamp of stamps) {
			const time = Date.parse(stamp);
			const position = interpolate(segmentAt(segments, time)!, time)!;
			const rotate = earthFrame(time);
			const sun = sunPosition(time);
			expect(look(rotate(position)).elevation).toBeGreaterThan(minimumElevation);
			expect(look(rotate(sun)).elevation > twilightElevation).toBe(visibleSun);
			expect(isSunlit(position, sun)).toBe(visibleSun);
			expect(await searchPasses(segments, location, time - 300_000, { until: time + 300_000 })).toEqual([]);
		}
	}
});

it("clips a visible pass at a segment boundary and never carries it through a gap", async () => {
	const { location, passes } = reference.chicago;
	const boundary = Date.parse(passes[0].start.time) + 20_000;
	const split = [
		{ ...segments.at(-1)!, until: boundary },
		{ ...segments.at(-1)!, from: boundary + 200_000 },
	];
	const [clipped] = await searchPasses(split, location, boundary - 60_000, { until: boundary + 150_000 });
	expect(clipped.limitedByCoverage).toBe(true);
	expect(clipped.end.time).toBe(boundary);
	expect(await searchPasses(split, location, boundary + 1, { until: boundary + 150_000 })).toEqual([]);
});

it("doesn't let a pass in the current time bucket consume the next preview's limit", async () => {
	const { location, passes: expected } = reference.chicago;
	const bucketEnd = Date.parse(expected[0].end.time) + 5_000;
	const passes = await searchPasses(segments, location, start, { limit: 1, limitAfter: bucketEnd });
	expect(passes).toHaveLength(2);
	expect(passes[1].start.time).toBeGreaterThan(bucketEnd);
});

it("finds a pass more than three days into the available forecast", async () => {
	const {
		location,
		passes: [expected],
	} = reference.chicago;
	const now = start - 4 * day;
	const initialSegment = { ...segments[0], epoch: now, from: now, until: now + 1000 };
	const passes = await searchPasses([initialSegment, ...segments], location, now, { limit: 1 });
	expect(passes).toHaveLength(1);
	expect(passes[0].start.time).toBeGreaterThan(now + 3 * day);
	close(passes[0].start.time, Date.parse(expected.start.time), 4000);
	close(passes[0].end.time, Date.parse(expected.end.time), 4000);
});

describe("searching in pieces", () => {
	it("pauses between batches, without changing the results", async () => {
		const pause = jest.fn(async () => {});
		const paused = await searchPasses(segments, chicago, start, { pause });
		const samples = segments.reduce((total, { from, until }) => total + (until - from) / 30_000, 0);

		expect(pause.mock.calls.length).toBeGreaterThan(samples / 240);
		expect(paused).toEqual(await searchPasses(segments, chicago, start));
		expect(paused).toHaveLength(2);
	});

	it("lets other work run while it goes", async () => {
		let turns = 0;
		let isDone = false;
		const tick = () => {
			turns += 1;
			if (!isDone) setTimeout(tick, 0);
		};
		setTimeout(tick, 0);

		await searchPasses(segments, chicago, start);
		isDone = true;

		expect(turns).toBeGreaterThan(5);
	});

	it("stops where a pause throws", async () => {
		const pause = jest.fn(async () => {
			throw new Error("stop");
		});

		await expect(searchPasses(segments, chicago, start, { pause })).rejects.toThrow("stop");
		expect(pause).toHaveBeenCalledTimes(1);
	});
});

it("shows the second of a sub-minute pass start and its duration", () => {
	const [{ start: rise, end: set }] = reference.sydney.passes;
	expect(formatLocalTime(Date.parse(rise.time), "UTC")).toMatch(/12:50:18.*UTC/);
	expect(formatDuration(Date.parse(set.time) - Date.parse(rise.time))).toBe("24 sec");
});

it("formats local date and zone across DST and the international date boundary", () => {
	const winter = Date.parse("2026-12-26T03:30:00Z");
	const summer = Date.parse("2026-07-26T03:30:00Z");
	expect(formatLocalTime(winter, "America/Chicago")).toMatch(/Dec 25.*9:30.*CST/);
	expect(formatLocalTime(summer, "America/Chicago")).toMatch(/Jul 25.*10:30.*CDT/);
	expect(formatLocalTime(winter, "Australia/Sydney")).toMatch(/Dec 26.*2:30/);
});

it("names eight compass directions", () => {
	expect([0, 44, 90, 135, 180, 225, 270, 315, 359].map(compass)).toEqual([
		"N",
		"NE",
		"E",
		"SE",
		"S",
		"SW",
		"W",
		"NW",
		"N",
	]);
});

it("validates manual coordinates and preserves a useful denied-location fallback", () => {
	expect(parseCoordinates(" 41.5 ", "-87.63")).toEqual({ latitude: 41.5, longitude: -87.63 });
	expect(parseCoordinates("+90", "-180")).toEqual({ latitude: 90, longitude: -180 });
	for (const [latitude, longitude] of [
		["", "0"],
		["90.01", "0"],
		["0", "-180.01"],
		["40N", "20"],
		["1e1", "0"],
	]) {
		expect(parseCoordinates(latitude, longitude)).toBeUndefined();
	}
	expect(locationError(1)).toMatch(/declined.*Enter your coordinates/);
	expect(locationError(3)).toMatch(/timed out/);
});
