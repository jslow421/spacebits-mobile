import { minute, type TimedSegment } from "./feed";
import type { Coordinates } from "./location";
import { earthFrame, interpolate, isSunlit, observe, sunPosition, type Look } from "./orbit";

export const minimumElevation = 10;
export const twilightElevation = -6;
/** How far apart the first elevation samples are. */
const coarseStep = 30_000;
/** Few enough samples to work out between two touches. */
const sampleBatch = 240;

export type PassPoint = Look & { time: number };
export type VisiblePass = {
	start: PassPoint;
	peak: PassPoint;
	end: PassPoint;
	limitedByCoverage: boolean;
};

function maximize(value: (time: number) => number, start: number, end: number) {
	while (end - start > 500) {
		const left = start + (end - start) / 3;
		const right = end - (end - start) / 3;
		if (value(left) < value(right)) start = left;
		else end = right;
	}
	return (start + end) / 2;
}

function transition(test: (time: number) => boolean, start: number, end: number, initial: boolean) {
	while (end - start > 500) {
		const middle = (start + end) / 2;
		if (test(middle) === initial) start = middle;
		else end = middle;
	}
	return initial ? start : end;
}

type Interval = [start: number, end: number];

function* eligibleIntervals(test: (time: number) => boolean, times: Iterable<number>): Generator<Interval> {
	let previous: number | undefined;
	let open: number | undefined;
	for (const time of times) {
		const eligible = test(time);
		if (eligible && open === undefined) {
			open = previous === undefined ? time : transition(test, previous, time, false);
		} else if (!eligible && open !== undefined && previous !== undefined) {
			yield [open, transition(test, previous, time, true)];
			open = undefined;
		}
		previous = time;
	}
	if (open !== undefined && previous !== undefined) yield [open, previous];
}

function* sampleTimes(start: number, end: number, step: number) {
	for (let time = start; time < end; time += step) yield time;
	yield end;
}

function* elevationTimes(elevation: (time: number) => number, start: number, end: number) {
	// Include refined local maxima even when both adjoining sample times are below 10°.
	let before: Pick<PassPoint, "time" | "elevation"> | undefined;
	let previous: Pick<PassPoint, "time" | "elevation"> | undefined;
	for (const time of sampleTimes(start, end, coarseStep)) {
		const height = elevation(time);
		if (previous) {
			const unseenPeak =
				before &&
				height < minimumElevation &&
				previous.elevation < minimumElevation &&
				before.elevation < minimumElevation &&
				previous.elevation > before.elevation &&
				previous.elevation > height;
			if (before && unseenPeak) {
				const peak = maximize(elevation, before.time, time);
				if (peak < previous.time) yield peak;
				yield previous.time;
				if (peak > previous.time) yield peak;
			} else {
				yield previous.time;
			}
		}
		before = previous;
		previous = { time, elevation: height };
	}
	yield end;
}

/**
 * Lets touches and drawing happen. Android pauses timers along with the activity, except while a background task
 * runs, so a search left behind there carries on when the app comes back.
 */
export const yieldToApp = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export interface SearchOptions {
	until?: number;
	limit?: number;
	limitAfter?: number;
	/** Awaited between pieces of work. Throwing abandons the search. */
	pause?: () => Promise<void>;
}

/** The web app's search, broken into pieces because a phone would otherwise stop responding for seconds. */
export async function searchPasses(
	segments: readonly TimedSegment[],
	coordinates: Coordinates,
	from: number,
	{
		until = segments.at(-1)?.until ?? from,
		limit = Infinity,
		limitAfter = from,
		pause = yieldToApp,
	}: SearchOptions = {},
): Promise<VisiblePass[]> {
	const passes: VisiblePass[] = [];
	let counted = 0;
	const lookFromObserver = observe(coordinates);
	for (const [index, segment] of segments.entries()) {
		const start = Math.max(from, segment.from);
		// Use the later segment at a shared endpoint. Refine each usable window independently.
		const sharedEnd = segment.until === segments[index + 1]?.from;
		const end = Math.min(until, segment.until - (sharedEnd ? 1 : 0));
		if (end <= start) continue;
		const lookCache = new Map<number, Look>();

		function lookAt(time: number): Look {
			const cached = lookCache.get(time);
			if (cached) return cached;
			const position = interpolate(segment, time);
			if (!position) return { azimuth: 0, elevation: -90 };
			const look = lookFromObserver(earthFrame(time)(position));
			lookCache.set(time, look);
			return look;
		}

		// Nearly all the time goes on the coarse samples, so fill the cache with them first, a batch at a time.
		let sampled = 0;
		for (const time of sampleTimes(start, end, coarseStep)) {
			lookAt(time);
			if (++sampled % sampleBatch === 0) await pause();
		}
		await pause();

		const elevation = (time: number) => lookAt(time).elevation;
		const aboveMinimum = (time: number) => elevation(time) >= minimumElevation;
		const geometricPasses = eligibleIntervals(aboveMinimum, elevationTimes(elevation, start, end));
		for (const [rise, set] of geometricPasses) {
			const isVisible = (time: number) => {
				const position = interpolate(segment, time);
				if (!position) return false;
				const sun = sunPosition(time);
				return (
					lookFromObserver(earthFrame(time)(sun)).elevation <= twilightElevation && isSunlit(position, sun)
				);
			};
			const opportunities = eligibleIntervals(isVisible, sampleTimes(rise, set, 5_000));
			for (const [visibleFrom, visibleUntil] of opportunities) {
				if (visibleUntil <= visibleFrom) continue;
				const peak = maximize(elevation, visibleFrom, visibleUntil);
				const peakTime = [visibleFrom, peak, visibleUntil].reduce((best, time) =>
					elevation(time) > elevation(best) ? time : best,
				);
				const point = (time: number) => ({ time, ...lookAt(time) });
				passes.push({
					start: point(visibleFrom),
					peak: point(peakTime),
					end: point(visibleUntil),
					limitedByCoverage:
						visibleFrom === segment.from || visibleUntil === segment.until - (sharedEnd ? 1 : 0),
				});
				if (visibleFrom > limitAfter && ++counted >= limit) return passes;
			}
			await pause();
		}
	}
	return passes;
}

export function passSearchStart(now: number) {
	// Retain the beginning of an opportunity that is already underway.
	return now - 15 * minute;
}
