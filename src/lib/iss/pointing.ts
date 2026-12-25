import { magvar } from "magvar";

import { countdown } from "../launches";
import { samePassWithin } from "./alerts";
import { compass, formatDuration, segmentAt, type TimedSegment } from "./feed";
import type { Coordinates } from "./location";
import { earthFrame, interpolate, observe, type Look } from "./orbit";
import type { VisiblePass } from "./passes";

/** In the phone's own axes: x to its right, y to its top edge, z out of the screen. */
export type Reading = { x: number; y: number; z: number };
export type Vector3 = [number, number, number];

/** How far from the target still counts as pointing at it, in degrees. */
export const onTargetWithin = 8;
/** Above this, a small wobble swings the compass direction a long way, so only the tilt is worth following. */
export const zenithElevation = 80;
/** A turn or a tilt smaller than this isn't worth asking for. */
const smallestMove = 5;
/** The time constant of the smoothing that steadies the arrow, in seconds. */
const smoothingTime = 0.2;
/** A target within this of straight behind doesn't change which way the person was told to turn. */
const behindMargin = 20;

const radians = Math.PI / 180;
const degrees = 1 / radians;

/** Which way is down. iOS reports gravity that way, and Android reports the opposite. */
export function downVector({ x, y, z }: Reading, platform: string): Vector3 {
	return platform === "android" ? [-x, -y, -z] : [x, y, z];
}

/**
 * Moves the smoothed value towards a new sample by how long it has been since the last, so that a sensor that reports
 * less often doesn't lag more.
 */
export function smooth<T extends number[]>(previous: T | undefined, sample: NoInfer<T>, seconds: number): T {
	if (!previous) return sample;
	const weight = 1 - Math.exp(-Math.max(0, seconds) / smoothingTime);
	return previous.map((value, index) => value + weight * (sample[index] - value)) as T;
}

const cross = ([ax, ay, az]: Vector3, [bx, by, bz]: Vector3): Vector3 => [
	ay * bz - az * by,
	az * bx - ax * bz,
	ax * by - ay * bx,
];

/**
 * Where the top edge of the phone points, with the azimuth from magnetic north. Nothing if the readings can't say,
 * as before the compass has started.
 */
export function pointingOf(down: Vector3, field: Vector3): Look | undefined {
	const weight = Math.hypot(...down);
	const strength = Math.hypot(...field);
	const east = cross(down, field);
	const spread = Math.hypot(...east);
	// A field straight up or down, as at the magnetic poles, has no north in it.
	if (!(weight > 0.1 && strength > 1 && spread > 0.02 * weight * strength)) return;
	const d = down.map((value) => value / weight) as Vector3;
	const e = east.map((value) => value / spread) as Vector3;
	const north = cross(e, d);
	return {
		azimuth: (Math.atan2(e[1], north[1]) * degrees + 360) % 360,
		elevation: Math.asin(Math.max(-1, Math.min(1, -d[1]))) * degrees,
	};
}

/** Whether the field, in microteslas, is so far from the Earth's (about 25 to 65) that something is disturbing it. */
export const isDisturbedField = (strength: number) => strength < 20 || strength > 70;

/** Degrees that magnetic north is east of true north. */
export const declinationAt = ({ latitude, longitude }: Coordinates, time: number) =>
	magvar(latitude, longitude, 0, new Date(time));

export const toTrueNorth = ({ azimuth, elevation }: Look, declination: number): Look => ({
	azimuth: (((azimuth + declination) % 360) + 360) % 360,
	elevation,
});

/** The angle between two directions, in degrees. */
export function separation(a: Look, b: Look): number {
	const cosine =
		Math.sin(a.elevation * radians) * Math.sin(b.elevation * radians) +
		Math.cos(a.elevation * radians) * Math.cos(b.elevation * radians) * Math.cos((a.azimuth - b.azimuth) * radians);
	return Math.acos(Math.max(-1, Math.min(1, cosine))) * degrees;
}

export interface Guidance {
	onTarget: boolean;
	/** Degrees to turn, to the right if positive. */
	turn?: number;
	/** Degrees to tilt the top edge, up if positive. */
	tilt?: number;
}

/**
 * How to move the phone from where it points to the target. `side` is the way it was last told to turn, positive for
 * right.
 */
export function guidance(phone: Look, target: Look, side = 0): Guidance {
	if (separation(phone, target) <= onTargetWithin) return { onTarget: true };
	// From -180 to 180, so that the way round is the short one, across north or not.
	let turn = ((((target.azimuth - phone.azimuth) % 360) + 540) % 360) - 180;
	// Straight behind, the short way swaps sides with every tremble, so the side already given is kept.
	if (side && Math.abs(turn) > 180 - behindMargin && Math.sign(turn) !== Math.sign(side)) {
		turn += 360 * Math.sign(side);
	}
	const phoneHigh = phone.elevation > zenithElevation;
	const targetHigh = target.elevation > zenithElevation;
	// With both nearly overhead, a target on the far side is reached by carrying on tilting, past straight up.
	const overTop = phoneHigh && targetHigh && Math.abs(turn) > 90;
	const tilt = (overTop ? 180 - target.elevation : target.elevation) - phone.elevation;
	const needsTilt = Math.abs(tilt) > smallestMove;
	// Near overhead a turn is only asked for when tilting can't get there.
	const needsTurn = phoneHigh || targetHigh ? !needsTilt : Math.abs(turn) > smallestMove;
	return { onTarget: false, turn: needsTurn ? turn : undefined, tilt: needsTilt ? tilt : undefined };
}

// Steps of 5°, so that the words don't flicker with every tremble of the hand.
const amount = (value: number) => `${Math.round(Math.abs(value) / 5) * 5}°`;

export function instructions({ onTarget, turn, tilt }: Guidance): string[] {
	if (onTarget) return ["On target"];
	const lines = [];
	if (turn !== undefined) lines.push(`Turn ${turn < 0 ? "left" : "right"} ${amount(turn)}`);
	if (tilt !== undefined) lines.push(`Tilt ${tilt < 0 ? "down" : "up"} ${amount(tilt)}`);
	return lines;
}

/** Which way the arrow points, in degrees clockwise from the top of the screen. */
export const arrowAngle = ({ turn = 0, tilt = 0 }: Guidance) => Math.atan2(turn, tilt) * degrees;

/** The pass that was asked for. A newer trajectory will have shifted it a little. */
export function findPass(passes: VisiblePass[], start: number): VisiblePass | undefined {
	const offset = (pass: VisiblePass) => Math.abs(pass.start.time - start);
	const [nearest] = [...passes].sort((a, b) => offset(a) - offset(b));
	return nearest && offset(nearest) < samePassWithin ? nearest : undefined;
}

export type Phase = "before" | "during" | "after";

export function phaseOf({ start, end }: VisiblePass, now: number): Phase {
	if (now < start.time) return "before";
	return now <= end.time ? "during" : "after";
}

/** Where the station is from a place, if the trajectory covers the time. */
export function lookAt(segments: readonly TimedSegment[], place: Coordinates, time: number): Look | undefined {
	const segment = segmentAt(segments, time);
	const position = segment && interpolate(segment, time);
	if (position) return observe(place)(earthFrame(time)(position));
}

export interface Target extends Look {
	/** Set during a pass without a live position, when this is a saved point of the pass instead. */
	standIn?: "peak" | "end";
}

/** What to point at: where the pass will appear, then the station itself. */
export function targetOf(pass: VisiblePass, now: number, live?: Look): Target {
	if (now < pass.start.time) return pass.start;
	if (live) return live;
	return now <= pass.peak.time ? { ...pass.peak, standIn: "peak" } : { ...pass.end, standIn: "end" };
}

/** Where the station goes from here. */
export function headingNext({ start, peak, end }: VisiblePass, now: number): string {
	const height = (elevation: number) => `${Math.round(elevation)}°`;
	// A pass can begin or finish at its highest point, as the station leaves or enters the Earth's shadow.
	if (now < peak.time && peak.time > start.time) {
		const climb = `It climbs to ${height(peak.elevation)} in the ${compass(peak.azimuth)}`;
		return peak.time < end.time
			? `${climb}, then heads ${compass(end.azimuth)}.`
			: `${climb} and disappears there.`;
	}
	return `It heads ${compass(end.azimuth)} and disappears ${height(end.elevation)} above the horizon.`;
}

export function formatWait(until: number, now: number): string {
	const { days, hours, minutes } = countdown(until, now);
	if (days) return `${days} ${days === 1 ? "day" : "days"} ${hours} hr`;
	if (hours) return `${hours} hr ${minutes} min`;
	return formatDuration(until - now);
}
