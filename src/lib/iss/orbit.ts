import {
	Body,
	GeoVector,
	KM_PER_AU,
	MakeTime,
	RotateVector,
	Rotation_EQJ_EQD,
	SiderealTime,
	Vector,
} from "astronomy-engine";

import type { TimedSegment } from "./feed";
import type { Coordinates } from "./location";

export type Position = [number, number, number];
export type Look = { azimuth: number; elevation: number };
const radians = Math.PI / 180;
const degrees = 1 / radians;
const earthRadiusKm = 6378.137;
const flattening = 1 / 298.257223563;
const eccentricitySquared = flattening * (2 - flattening);
const sunRadiusKm = 695700;

export function interpolate(segment: TimedSegment, time: number): Position | undefined {
	if (time < segment.from || time > segment.until) return;
	const { vectors, epoch } = segment;
	let lower = 0;
	let upper = vectors.length - 1;
	while (upper - lower > 1) {
		const middle = Math.floor((upper + lower) / 2);
		if (epoch + 1000 * vectors[middle][0] <= time) lower = middle;
		else upper = middle;
	}

	const start = vectors[lower];
	const end = vectors[upper];
	const startTime = epoch + 1000 * start[0];
	const endTime = epoch + 1000 * end[0];
	if (time === startTime) return [start[1], start[2], start[3]];
	if (time === endTime) return [end[1], end[2], end[3]];
	if (time < startTime || time > endTime) return;

	const dt = end[0] - start[0];
	const u = (time - startTime) / (1000 * dt);
	const u2 = u * u;
	const u3 = u2 * u;
	const h00 = 2 * u3 - 3 * u2 + 1;
	const h10 = u3 - 2 * u2 + u;
	const h01 = -2 * u3 + 3 * u2;
	const h11 = u3 - u2;

	const axis = (index: 1 | 2 | 3) =>
		h00 * start[index] + h10 * dt * start[index + 3] + h01 * end[index] + h11 * dt * end[index + 3];
	return [axis(1), axis(2), axis(3)];
}

export function earthFrame(time: number) {
	const date = MakeTime(new Date(time));
	// Astronomy Engine's EQJ uses the mean J2000 equator and equinox, matching EME2000.
	// Rotate through the true equator/equinox of date using precession and nutation,
	// then through apparent sidereal time (UTC approximates UT1, no polar motion).
	const rotation = Rotation_EQJ_EQD(date);
	const siderealAngle = SiderealTime(date) * 15 * radians;
	const cos = Math.cos(siderealAngle);
	const sin = Math.sin(siderealAngle);
	return (position: Position): Position => {
		const [x, y, z] = position;
		const ofDate = RotateVector(rotation, new Vector(x, y, z, date));
		return [ofDate.x * cos + ofDate.y * sin, -ofDate.x * sin + ofDate.y * cos, ofDate.z];
	};
}

export function observe({ latitude, longitude }: Coordinates) {
	const sinLat = Math.sin(latitude * radians);
	const cosLat = Math.cos(latitude * radians);
	const sinLon = Math.sin(longitude * radians);
	const cosLon = Math.cos(longitude * radians);
	const normal = earthRadiusKm / Math.sqrt(1 - eccentricitySquared * sinLat * sinLat);
	const origin: Position = [
		normal * cosLat * cosLon,
		normal * cosLat * sinLon,
		normal * (1 - eccentricitySquared) * sinLat,
	];

	return (position: Position): Look => {
		const [x, y, z] = position.map((component, index) => component - origin[index]);
		const horizontal = cosLon * x + sinLon * y;
		const east = -sinLon * x + cosLon * y;
		const north = -sinLat * horizontal + cosLat * z;
		const up = cosLat * horizontal + sinLat * z;
		return {
			azimuth: (Math.atan2(east, north) * degrees + 360) % 360,
			elevation: Math.atan2(up, Math.hypot(north, east)) * degrees,
		};
	};
}

export function sunPosition(time: number): Position {
	const sun = GeoVector(Body.Sun, new Date(time), false);
	return [sun.x * KM_PER_AU, sun.y * KM_PER_AU, sun.z * KM_PER_AU];
}

export function isSunlit(position: Position, sun: Position): boolean {
	const [x, y, z] = position;
	const [sx, sy, sz] = sun.map((component, index) => component - position[index]);
	const distanceToEarth = Math.hypot(x, y, z);
	const distanceToSun = Math.hypot(sx, sy, sz);
	const cosSeparation = -(x * sx + y * sy + z * sz) / (distanceToEarth * distanceToSun);
	const earthDisk = Math.asin(earthRadiusKm / distanceToEarth);
	const sunDisk = Math.asin(sunRadiusKm / distanceToSun);
	// Both disk radii and their separation are measured from the station.
	return cosSeparation < Math.cos(earthDisk - sunDisk);
}
