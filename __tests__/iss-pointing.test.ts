import { alertPassStart, passAlert } from "@/lib/iss/alerts";
import { minute, timeSegments, utcMillis } from "@/lib/iss/feed";
import type { VisiblePass } from "@/lib/iss/passes";
import {
	arrowAngle,
	declinationAt,
	downVector,
	findPass,
	formatWait,
	guidance,
	headingNext,
	instructions,
	isDisturbedField,
	lookAt,
	phaseOf,
	pointingOf,
	separation,
	smooth,
	targetOf,
	toTrueNorth,
	type Reading,
	type Vector3,
} from "@/lib/iss/pointing";

import { chicago, end, feed, reference, start, sydney } from "./helpers/iss";

/**
 * Magnetic field readings for a field that dips 60°, as around the middle of the northern hemisphere, with the phone
 * held in named ways. Each axis of the phone is named by the way it faces, so the readings can be checked by eye.
 * `acceleration` is what iOS reports, which is the direction of gravity.
 */
const horizontal = 25;
const dip = 25 * Math.sqrt(3);
const held: [string, Reading, Reading, number, number][] = [
	// name, acceleration on iOS, field, azimuth, elevation
	["flat, top to the north", { x: 0, y: 0, z: -1 }, { x: 0, y: horizontal, z: -dip }, 0, 0],
	["flat, top to the east", { x: 0, y: 0, z: -1 }, { x: -horizontal, y: 0, z: -dip }, 90, 0],
	["flat, top to the south", { x: 0, y: 0, z: -1 }, { x: 0, y: -horizontal, z: -dip }, 180, 0],
	["flat, top to the west", { x: 0, y: 0, z: -1 }, { x: horizontal, y: 0, z: -dip }, 270, 0],
	// Turned onto its right edge, the phone's x axis points down and its z axis west.
	["on its side, top to the north", { x: 1, y: 0, z: 0 }, { x: dip, y: horizontal, z: 0 }, 0, 0],
	// Face down, x points west and z down.
	["face down, top to the north", { x: 0, y: 0, z: 1 }, { x: 0, y: horizontal, z: dip }, 0, 0],
	// Top edge raised 45° to the north: the top faces north and up, the screen south and up.
	[
		"raised 45°, to the north",
		{ x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 },
		{ x: 0, y: (horizontal - dip) * Math.SQRT1_2, z: -(horizontal + dip) * Math.SQRT1_2 },
		0,
		45,
	],
	// Top edge raised 45° to the east.
	[
		"raised 45°, to the east",
		{ x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 },
		{ x: -horizontal, y: -dip * Math.SQRT1_2, z: -dip * Math.SQRT1_2 },
		90,
		45,
	],
	// Top edge lowered 45° to the north.
	[
		"lowered 45°, to the north",
		{ x: 0, y: Math.SQRT1_2, z: -Math.SQRT1_2 },
		{ x: 0, y: (horizontal + dip) * Math.SQRT1_2, z: (horizontal - dip) * Math.SQRT1_2 },
		0,
		-45,
	],
];

const vector = ({ x, y, z }: Reading): Vector3 => [x, y, z];
const negated = ({ x, y, z }: Reading) => ({ x: -x, y: -y, z: -z });
const close = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

describe("where the phone points", () => {
	it.each(held)("%s", (_, acceleration, field, azimuth, elevation) => {
		for (const [platform, reading] of [
			["ios", acceleration],
			["android", negated(acceleration)],
		] as const) {
			const look = pointingOf(downVector(reading, platform), vector(field))!;
			expect(close(look.azimuth, azimuth)).toBeCloseTo(0);
			expect(look.elevation).toBeCloseTo(elevation);
		}
	});

	it.each(["ios", "android"])("is straight up with the phone upright on %s", (platform) => {
		const upright = { x: 0, y: -1, z: 0 };
		const reading = platform === "android" ? negated(upright) : upright;

		const look = pointingOf(downVector(reading, platform), [0, -dip, -horizontal])!;

		expect(look.elevation).toBeCloseTo(90);
	});

	it("says nothing when the readings can't tell", () => {
		// Nothing from a compass that hasn't started, a phone in free fall, and a field along gravity.
		expect(pointingOf([0, 0, -1], [0, 0, 0])).toBeUndefined();
		expect(pointingOf([0, 0, 0], [0, 25, -40])).toBeUndefined();
		expect(pointingOf([0, 0, -1], [0, 0, -50])).toBeUndefined();
	});

	it("eases towards each new reading", () => {
		expect(smooth(undefined, [1, 0, 0], 0)).toEqual([1, 0, 0]);
		// One time constant covers about two thirds of the way.
		expect(smooth([0, 0], [10, -10], 0.2)).toEqual([expect.closeTo(6.32), expect.closeTo(-6.32)]);
		expect(smooth([4], [10], 0)).toEqual([4]);
	});

	it("lags no more at 5 readings a second than at 10", () => {
		const after = (second: number, rate: number) => {
			let value: [number] | undefined = [0];
			for (let sample = 0; sample < second * rate; sample++) value = smooth(value, [10], 1 / rate);
			return value[0];
		};

		expect(after(0.4, 5)).toBeCloseTo(after(0.4, 10));
		expect(after(0.4, 5)).toBeGreaterThan(8);
	});

	it("notices a field far from the Earth's", () => {
		expect([10, 80, 400].every(isDisturbedField)).toBe(true);
		expect([23, 50, 65].some(isDisturbedField)).toBe(false);
	});
});

describe("true north", () => {
	const time = start;

	it("is a few degrees from magnetic north, one way in Chicago and the other in Sydney", () => {
		const inChicago = declinationAt(chicago, time);
		const inSydney = declinationAt(sydney, time);

		// West of true north in Chicago, so negative, and well to the east in Sydney.
		expect(inChicago).toBeGreaterThan(-6);
		expect(inChicago).toBeLessThan(-3);
		expect(inSydney).toBeGreaterThan(11);
		expect(inSydney).toBeLessThan(15);
	});

	it("moves magnetic directions by that much, around north too", () => {
		expect(toTrueNorth({ azimuth: 0, elevation: 10 }, -4)).toEqual({ azimuth: 356, elevation: 10 });
		expect(toTrueNorth({ azimuth: 355, elevation: 10 }, 13)).toEqual({ azimuth: 8, elevation: 10 });
	});
});

describe("guidance", () => {
	const at = (azimuth: number, elevation: number) => ({ azimuth, elevation });
	const say = (phone: ReturnType<typeof at>, target: ReturnType<typeof at>) => instructions(guidance(phone, target));

	it("measures the angle between two directions", () => {
		expect(separation(at(0, 0), at(90, 0))).toBeCloseTo(90);
		expect(separation(at(359, 0), at(1, 0))).toBeCloseTo(2);
		expect(separation(at(0, 85), at(180, 85))).toBeCloseTo(10);
		expect(separation(at(12, 34), at(12, 34))).toBeCloseTo(0);
	});

	it("says which way to turn and tilt", () => {
		expect(say(at(0, 10), at(40, 10))).toEqual(["Turn right 40°"]);
		expect(say(at(90, 10), at(90, 25))).toEqual(["Tilt up 15°"]);
		expect(say(at(90, 50), at(60, 20))).toEqual(["Turn left 30°", "Tilt down 30°"]);
	});

	it("takes the short way across north", () => {
		expect(say(at(350, 20), at(20, 20))).toEqual(["Turn right 30°"]);
		expect(say(at(20, 20), at(350, 20))).toEqual(["Turn left 30°"]);
	});

	it("keeps to one side for a target straight behind", () => {
		const ahead = at(0, 20);

		expect(instructions(guidance(ahead, at(175, 20), -1))).toEqual(["Turn left 185°"]);
		expect(instructions(guidance(ahead, at(185, 20), 1))).toEqual(["Turn right 185°"]);
		expect(instructions(guidance(ahead, at(175, 20), 1))).toEqual(["Turn right 175°"]);
		// Well round to one side, the short way wins again.
		expect(instructions(guidance(ahead, at(150, 20), -1))).toEqual(["Turn right 150°"]);
	});

	it("is on target within 8°", () => {
		expect(say(at(100, 30), at(104, 35))).toEqual(["On target"]);
		expect(say(at(357, 0), at(4, 0))).toEqual(["On target"]);
		expect(say(at(100, 30), at(100, 39))).toEqual(["Tilt up 10°"]);
		// High up, a large change of compass direction is a small angle.
		expect(say(at(0, 75), at(25, 75))).toEqual(["On target"]);
	});

	it("goes by tilt alone when either is nearly overhead", () => {
		expect(say(at(200, 40), at(10, 85))).toEqual(["Tilt up 45°"]);
		expect(say(at(200, 86), at(10, 30))).toEqual(["Tilt down 55°"]);
		expect(say(at(12, 88), at(10, 70))).toEqual(["Tilt down 20°"]);
	});

	it("carries on past straight up to a target just the other side", () => {
		expect(say(at(180, 82), at(0, 84))).toEqual(["Tilt up 15°"]);
	});

	it("asks for a turn overhead only when tilting can't get there", () => {
		expect(say(at(90, 82), at(0, 82))).toEqual(["Turn left 90°"]);
	});

	it("always has something to say", () => {
		const directions = [0, 45, 90, 135, 180, 225, 315].flatMap((azimuth) =>
			[-60, 0, 30, 70, 79, 81, 84, 89].map((elevation) => at(azimuth, elevation)),
		);
		for (const phone of directions) {
			for (const target of directions) expect(say(phone, target)).not.toEqual([]);
		}
	});

	it("points the arrow the way to move", () => {
		expect(arrowAngle({ onTarget: false, tilt: 20 })).toBe(0);
		expect(arrowAngle({ onTarget: false, turn: 20 })).toBe(90);
		expect(arrowAngle({ onTarget: false, tilt: -20 })).toBe(180);
		expect(arrowAngle({ onTarget: false, turn: -30, tilt: 30 })).toBeCloseTo(-45);
	});
});

describe("following a pass", () => {
	const point = (time: number, azimuth: number, elevation: number) => ({ time, azimuth, elevation });
	const pass: VisiblePass = {
		start: point(100 * minute, 270, 10),
		peak: point(103 * minute, 180, 50),
		end: point(106 * minute, 90, 15),
		limitedByCoverage: false,
	};

	it("finds the pass that was asked for, though it has shifted a little", () => {
		const later = { ...pass, start: point(200 * minute, 0, 10) };

		expect(findPass([pass, later], 100 * minute)).toBe(pass);
		expect(findPass([pass, later], 196 * minute)).toBe(later);
		expect(findPass([pass, later], 150 * minute)).toBeUndefined();
		expect(findPass([], 100 * minute)).toBeUndefined();
		expect(findPass([pass], NaN)).toBeUndefined();
	});

	it("gets the start of a pass back from its alert", () => {
		const { identifier } = passAlert({ ...pass, start: point(100 * minute + 0.4, 270, 10) }, true);

		expect(alertPassStart(identifier)).toBe(100 * minute);
	});

	it("knows where in the pass it is", () => {
		expect(phaseOf(pass, 99 * minute)).toBe("before");
		expect(phaseOf(pass, 100 * minute)).toBe("during");
		expect(phaseOf(pass, 106 * minute)).toBe("during");
		expect(phaseOf(pass, 107 * minute)).toBe("after");
	});

	it("points at where the station appears, and then at the station", () => {
		const live = { azimuth: 200, elevation: 30 };

		expect(targetOf(pass, 99 * minute, live)).toBe(pass.start);
		expect(targetOf(pass, 101 * minute, live)).toBe(live);
	});

	it("stands in the saved peak and then the saved end without a live position", () => {
		expect(targetOf(pass, 101 * minute)).toEqual({ ...pass.peak, standIn: "peak" });
		expect(targetOf(pass, 104 * minute)).toEqual({ ...pass.end, standIn: "end" });
	});

	it("works the live position out from the trajectory", () => {
		const [first] = reference.chicago.passes;

		const look = lookAt(timeSegments(feed), chicago, utcMillis(first.start.time))!;

		expect(look.azimuth).toBeCloseTo(first.start.azimuth, 0);
		expect(look.elevation).toBeCloseTo(first.start.elevation, 0);
		expect(lookAt(timeSegments(feed), chicago, end + minute)).toBeUndefined();
		expect(lookAt([], chicago, start)).toBeUndefined();
	});

	it("says where the station goes next", () => {
		expect(headingNext(pass, 99 * minute)).toBe("It climbs to 50° in the S, then heads E.");
		expect(headingNext(pass, 104 * minute)).toBe("It heads E and disappears 15° above the horizon.");
		expect(headingNext({ ...pass, peak: pass.start }, 99 * minute)).toMatch(/^It heads E/);
		expect(headingNext({ ...pass, peak: pass.end }, 99 * minute)).toBe(
			"It climbs to 15° in the E and disappears there.",
		);
	});

	it("says how long to wait", () => {
		expect(formatWait(252_000, 0)).toBe("4 min 12 sec");
		expect(formatWait(125 * minute, 0)).toBe("2 hr 5 min");
		expect(formatWait(26 * 60 * minute, 0)).toBe("1 day 2 hr");
	});
});
