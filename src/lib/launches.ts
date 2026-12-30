import type { Launch, LaunchCode, LaunchesResponse } from "@/api/models";

import { collectionTime, parseTime } from "./time";

export { collectionTime, parseTime };

export const maxLaunches = 25;

/** The backend collects the schedule every 15 minutes, so a copy this old has missed several turns. */
const staleAfter = 60 * 60_000;
const day = 24 * 60 * 60_000;
/** The furthest any time zone runs behind UTC, so a date that ended this long ago in UTC is over everywhere. */
const behindUtc = 12 * 60 * 60_000;

/** Launch Library's IDs. Only "Go" with a time to the second or minute is confirmed. */
const go = 1;
const statusLabels: Record<number, string> = {
	[go]: "Go for launch",
	2: "To be determined",
	5: "On hold",
	8: "To be confirmed",
};
const precision = { second: 0, minute: 1, day: 5, week: 6, month: 7, firstQuarter: 8, lastQuarter: 11 };
const half = { first: 12, second: 13 };
const year = 14;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isLaunchId = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

const optional = [
	"mission",
	"provider",
	"vehicle",
	"pad",
	"location",
	"orbit",
	"mission_description",
	"weather_concerns",
] as const;
const times = ["liftoff_at", "window_start", "window_end"] as const;

const isTime = (value: unknown) => typeof value === "string" && parseTime(value) !== undefined;
const isText = (value: unknown) => value === null || value === undefined || typeof value === "string";
const isCode = (value: unknown) =>
	value === null ||
	value === undefined ||
	(typeof value === "object" &&
		Number.isInteger((value as LaunchCode).id) &&
		isText((value as LaunchCode).name) &&
		isText((value as LaunchCode).abbrev));

function isLaunch(row: unknown): row is Launch {
	if (typeof row !== "object" || row === null) return false;
	const launch = row as Record<keyof Launch, unknown>;
	const { probability } = launch;
	return (
		isLaunchId(launch.id) &&
		typeof launch.name === "string" &&
		launch.name.trim() !== "" &&
		isTime(launch.net) &&
		optional.every((key) => isText(launch[key])) &&
		times.every((key) => launch[key] === null || launch[key] === undefined || isTime(launch[key])) &&
		isCode(launch.status) &&
		isCode(launch.net_precision) &&
		(probability === null ||
			probability === undefined ||
			(typeof probability === "number" && probability >= 0 && probability <= 100))
	);
}

/**
 * Accepts a response only if every row holds up. Dropping a bad row instead would make a followed launch look
 * as if it had been pulled from the schedule, so the last good copy is kept.
 */
export function isLaunchesResponse(data: LaunchesResponse): boolean {
	if (collectionTime(data?.updated_at) === undefined || !Array.isArray(data.launches)) return false;
	const rows: unknown[] = data.launches;
	return rows.every(isLaunch) && new Set(data.launches.map(({ id }) => id)).size === rows.length;
}

/**
 * Whether the schedule was collected too long ago to act on. A cached copy ages too, so ask at the time of use.
 */
export function isScheduleOutdated(updatedAt: string | undefined, now: number): boolean {
	const collected = collectionTime(updatedAt);
	return collected === undefined || now - collected > staleAfter;
}

/** When a copy collected at `updatedAt` stops being current. */
export function outdatedAt(updatedAt: string): number {
	return (collectionTime(updatedAt) ?? 0) + staleAfter + 1;
}

const isExact = ({ status, net_precision }: Launch) =>
	status?.id === go && (net_precision?.id === precision.second || net_precision?.id === precision.minute);

/** The confirmed liftoff time. A hold, a tentative time or a coarse estimate has none, whatever the row says. */
export function liftoffTime(launch: Launch): number | undefined {
	return isExact(launch) ? parseTime(launch.liftoff_at) : undefined;
}

/** The window around a confirmed liftoff. Equal bounds are an instant. */
export function launchWindow(launch: Launch): { start: number; end: number } | undefined {
	const liftoff = liftoffTime(launch);
	const start = parseTime(launch.window_start);
	const end = parseTime(launch.window_end);
	if (liftoff === undefined || start === undefined || end === undefined) return undefined;
	return start <= liftoff && liftoff <= end ? { start, end } : undefined;
}

export function statusLabel(launch: Launch): string {
	return statusLabels[launch.status?.id ?? -1] ?? "Status unknown";
}

const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const utcDay = utc({ weekday: "short", month: "short", day: "numeric" });
const utcWeek = utc({ month: "short", day: "numeric" });
const utcMonth = utc({ month: "short", year: "numeric" });

const mondayBefore = (time: number) => {
	const date = new Date(time);
	const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
	return midnight - ((date.getUTCDay() + 6) % 7) * day;
};

/**
 * The date of a launch with no confirmed time, in UTC and no more exact than the schedule is. A month estimate
 * can sit at midnight on its last day, so neither a time nor a change of time zone may show through.
 */
export function coarseDate(launch: Launch): string {
	const id = launch.net_precision?.id;
	const net = parseTime(launch.net);
	if (id === undefined || net === undefined || id < 0) return "Date TBD";
	const inYear = new Date(net).getUTCFullYear();
	if (id <= precision.day) return utcDay.format(net);
	if (id === precision.week) return `Week of ${utcWeek.format(mondayBefore(net))}`;
	if (id === precision.month) return utcMonth.format(net);
	if (id >= precision.firstQuarter && id <= precision.lastQuarter) return `Q${id - precision.month} ${inYear}`;
	if (id === half.first || id === half.second) return `H${id - half.first + 1} ${inYear}`;
	return id === year ? String(inYear) : "Date TBD";
}

/** Whether the coarse date names a day. */
export function isDatedToDay(launch: Launch): boolean {
	const id = launch.net_precision?.id;
	return id !== undefined && id >= 0 && id <= precision.day && parseTime(launch.net) !== undefined;
}

/** When the coarse date is over everywhere, or undefined if that can't be told. */
export function periodEnd(launch: Launch): number | undefined {
	const id = launch.net_precision?.id;
	const net = parseTime(launch.net);
	if (id === undefined || net === undefined || id < 0) return undefined;
	const date = new Date(net);
	const [inYear, month] = [date.getUTCFullYear(), date.getUTCMonth()];
	let end: number;
	if (id <= precision.day) end = Date.UTC(inYear, month, date.getUTCDate() + 1);
	else if (id === precision.week) end = mondayBefore(net) + 7 * day;
	else if (id === precision.month) end = Date.UTC(inYear, month + 1, 1);
	else if (id <= precision.lastQuarter) end = Date.UTC(inYear, (id - precision.month) * 3, 1);
	else if (id === half.first || id === half.second) end = Date.UTC(inYear, (id - half.first + 1) * 6, 1);
	else if (id === year) end = Date.UTC(inYear + 1, 0, 1);
	else return undefined;
	return end + behindUtc;
}

/**
 * Whether the confirmed time has gone by, which says nothing about how the launch went. A later collection
 * takes `liftoff_at` off such a row, so a "Go" time that has passed counts too.
 */
export function hasPassed(launch: Launch, now: number): boolean {
	const liftoff = liftoffTime(launch);
	if (liftoff !== undefined) return liftoff <= now;
	const net = parseTime(launch.net);
	return isExact(launch) && net !== undefined && net <= now;
}

/** Whether there is nothing left to wait for: the time, or else the whole of the coarse date, has gone by. */
export function isOver(launch: Launch, now: number): boolean {
	if (hasPassed(launch, now)) return true;
	return liftoffTime(launch) === undefined && (periodEnd(launch) ?? Infinity) <= now;
}

const byNet = (a: Launch, b: Launch) => parseTime(a.net)! - parseTime(b.net)!;

/** The schedule soonest first, as many of them as are shown. */
export function scheduledLaunches(launches: Launch[]): Launch[] {
	return [...launches].sort(byNet).slice(0, maxLaunches);
}

/** Picks the launch to feature: the earliest still to come. */
export function nextLaunch(launches: Launch[], now: number): Launch | undefined {
	return scheduledLaunches(launches).find((launch) => !isOver(launch, now));
}

/** The launches confirmed for before `end`, soonest first. Nothing else can be placed in a night. */
export function launchesBefore(launches: Launch[], end: number, now: number): Launch[] {
	return scheduledLaunches(launches)
		.filter((launch) => {
			const time = liftoffTime(launch);
			return time !== undefined && time > now && time < end;
		})
		.sort((a, b) => liftoffTime(a)! - liftoffTime(b)!);
}

/** The mission, or else the display name without the vehicle that's shown beside it. */
export function launchTitle({ name, mission, vehicle }: Launch): string {
	if (mission?.trim()) return mission.trim();
	const prefix = `${vehicle?.trim()} | `;
	return (vehicle && name.startsWith(prefix) ? name.slice(prefix.length) : name).trim();
}

export function launchSubtitle(launch: Launch): string {
	return [launch.vehicle, launch.provider].filter(Boolean).join(" · ") || "Vehicle TBD";
}

export function launchSite(launch: Launch): string | undefined {
	return [launch.pad, launch.location].filter(Boolean).join(", ") || undefined;
}

export interface Countdown {
	days: number;
	hours: number;
	minutes: number;
	seconds: number;
}

export function countdown(until: number, now: number): Countdown {
	const total = Math.max(0, Math.ceil((until - now) / 1000));
	return {
		days: Math.floor(total / 86_400),
		hours: Math.floor(total / 3600) % 24,
		minutes: Math.floor(total / 60) % 60,
		seconds: total % 60,
	};
}
