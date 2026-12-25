export const nasaTrajectory =
	"https://nasa-public-data.s3.amazonaws.com/iss-coords/current/ISS_OEM/ISS.OEM_J2K_EPH.txt";
export const nasaSightings = "https://www.nasa.gov/spot-the-station/";
export const minute = 60_000;
export const day = 24 * 60 * minute;

type Vector = [number, number, number, number, number, number, number];
export type IssSegment = {
	epochUtc: string;
	validFromUtc: string;
	validUntilUtc: string;
	vectors: Vector[];
};

export type IssFeed = {
	schemaVersion: 1;
	source: { name: string; url: string };
	objectId: "1998-067A";
	center: "EARTH";
	referenceFrame: "EME2000";
	timeSystem: "UTC";
	positionUnit: "km";
	velocityUnit: "km/s";
	sourceGeneratedAtUtc: string;
	fetchedAtUtc: string;
	validFromUtc: string;
	validUntilUtc: string;
	segments: IssSegment[];
};

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

export function utcMillis(timestamp: string): number {
	// Preserve fractional seconds in the OEM instead of truncating to whole milliseconds.
	const seconds = Date.parse(timestamp.slice(0, 19) + "Z");
	return timestamp[19] === "." ? seconds + Number("0" + timestamp.slice(19, -1)) * 1000 : seconds;
}

function timestamp(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/.test(value)) return false;
	const seconds = Date.parse(value.slice(0, 19) + "Z");
	return Number.isFinite(seconds) && new Date(seconds).toISOString().slice(0, 19) === value.slice(0, 19);
}

function validSegment(segment: unknown): segment is IssSegment {
	if (
		!record(segment) ||
		!timestamp(segment.epochUtc) ||
		!timestamp(segment.validFromUtc) ||
		!timestamp(segment.validUntilUtc) ||
		!Array.isArray(segment.vectors) ||
		segment.vectors.length < 2
	)
		return false;

	const epoch = utcMillis(segment.epochUtc);
	const from = utcMillis(segment.validFromUtc);
	const until = utcMillis(segment.validUntilUtc);
	let previous = -1;
	for (const vector of segment.vectors) {
		if (!Array.isArray(vector) || vector.length !== 7 || !vector.every(Number.isFinite)) return false;
		const [offset, x, y, z, vx, vy, vz] = vector;
		if (
			!Number.isFinite(offset) ||
			(previous === -1 ? offset !== 0 : offset <= previous || offset - previous > 240 + 1e-9)
		)
			return false;
		const radius = Math.hypot(x, y, z);
		const speed = Math.hypot(vx, vy, vz);
		if (!(radius >= 6400 && radius <= 7500 && speed >= 6 && speed <= 9)) return false;
		previous = offset;
	}
	return from >= epoch && until > from && until <= epoch + previous * 1000 && previous <= (16 * day) / 1000;
}

export function isIssFeed(data: unknown): data is IssFeed {
	if (
		!record(data) ||
		data.schemaVersion !== 1 ||
		data.objectId !== "1998-067A" ||
		data.center !== "EARTH" ||
		data.referenceFrame !== "EME2000" ||
		data.timeSystem !== "UTC" ||
		data.positionUnit !== "km" ||
		data.velocityUnit !== "km/s" ||
		!record(data.source) ||
		data.source.name !== "NASA/JSC/FOD/TOPO" ||
		data.source.url !== nasaTrajectory ||
		!timestamp(data.sourceGeneratedAtUtc) ||
		!timestamp(data.fetchedAtUtc) ||
		!timestamp(data.validFromUtc) ||
		!timestamp(data.validUntilUtc) ||
		!Array.isArray(data.segments) ||
		data.segments.length === 0
	)
		return false;

	const from = utcMillis(data.validFromUtc);
	const until = utcMillis(data.validUntilUtc);
	if (utcMillis(data.fetchedAtUtc) < utcMillis(data.sourceGeneratedAtUtc) || until - from > 16 * day) return false;
	let previousEnd = from;
	for (const segment of data.segments) {
		if (!validSegment(segment) || utcMillis(segment.validFromUtc) < previousEnd) return false;
		previousEnd = utcMillis(segment.validUntilUtc);
	}
	return utcMillis(data.segments[0].validFromUtc) === from && previousEnd === until;
}

export type TimedSegment = { epoch: number; from: number; until: number; vectors: Vector[] };

export function timeSegments(feed: IssFeed): TimedSegment[] {
	return feed.segments.map(({ epochUtc, validFromUtc, validUntilUtc, vectors }) => ({
		epoch: utcMillis(epochUtc),
		from: utcMillis(validFromUtc),
		until: utcMillis(validUntilUtc),
		vectors,
	}));
}

export function segmentAt(segments: readonly TimedSegment[], time: number): TimedSegment | undefined {
	for (let index = segments.length - 1; index >= 0; index--) {
		const segment = segments[index];
		if (time >= segment.from) return time <= segment.until ? segment : undefined;
	}
}

/** Whether NASA issued the trajectory long enough ago that a manoeuvre since could have moved the station. */
export const isOlderTrajectory = (generatedAt: number, now: number) => now - generatedAt > 4 * day;

export const olderTrajectoryWarning = (generatedAt: number, now: number) =>
	`Older NASA trajectory, ${formatAge(now - generatedAt)}. Times and directions may have changed.`;

export function formatDuration(milliseconds: number) {
	const seconds = Math.max(1, Math.round(milliseconds / 1000));
	const minutes = Math.floor(seconds / 60);
	const remainder = seconds % 60;
	return minutes ? `${minutes} min${remainder ? ` ${remainder} sec` : ""}` : `${seconds} sec`;
}

export function compass(azimuth: number) {
	return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(azimuth / 45) % 8];
}

/** To the second, because a pass can be over in less than a minute. */
export function formatLocalTime(time: number, timeZone?: string) {
	return new Intl.DateTimeFormat("en-US", {
		timeZone,
		weekday: "short",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		second: "2-digit",
		timeZoneName: "short",
	}).format(time);
}

export function formatAge(milliseconds: number) {
	const hours = Math.max(0, Math.floor(milliseconds / (60 * minute)));
	if (hours < 1) return "less than an hour old";
	if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} old`;
	const days = Math.floor(hours / 24);
	return `${days} ${days === 1 ? "day" : "days"} old`;
}
