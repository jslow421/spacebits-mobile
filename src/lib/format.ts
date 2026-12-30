import type { Launch } from "@/api/models";

import { coarseDate, isDatedToDay, liftoffTime } from "./launches";

// A formatter keeps the time zone it was created with, so local times get a new one on each call.
const formatLocal = (timestamp: number, options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat("en-US", options).format(timestamp);
const utc = new Intl.DateTimeFormat("en-US", {
	month: "short",
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: "UTC",
});
const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const formatDayAndTime = (timestamp: number) =>
	formatLocal(timestamp, {
		weekday: "short",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		timeZoneName: "short",
	});
export const formatStamp = (timestamp: number) =>
	formatLocal(timestamp, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const formatDate = (timestamp: number) =>
	formatLocal(timestamp, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export const formatUtc = (timestamp: number) => `${utc.format(timestamp)} UTC`;
export const formatWhole = (value: number) => wholeNumber.format(value);

/** How long ago something was, roughly: in whole hours, or in days from two days on. For an hour or more. */
export function formatAge(age: number): string {
	const hours = Math.floor(age / 3_600_000);
	if (hours === 1) return "1 hour ago";
	return hours < 48 ? `${hours} hours ago` : `${formatWhole(Math.floor(hours / 24))} days ago`;
}

/** The local day of a confirmed time, or else the coarse date. A day in UTC says so, to set it apart. */
export function launchDay(launch: Launch): string {
	const liftoff = liftoffTime(launch);
	if (liftoff !== undefined) return formatLocal(liftoff, { weekday: "short", month: "short", day: "numeric" });
	const date = coarseDate(launch);
	return isDatedToDay(launch) ? `${date} UTC` : date;
}

const formatClock = (timestamp: number) => formatLocal(timestamp, { hour: "numeric", minute: "2-digit" });

/** The local time of a confirmed liftoff. */
export function launchTime(launch: Launch): string {
	const liftoff = liftoffTime(launch);
	return liftoff === undefined ? "Time TBD" : formatClock(liftoff);
}

/** The day and time in full, as far as they are known. */
export function launchWhen(launch: Launch): string {
	return `${launchDay(launch)} · ${launchTime(launch)}`;
}
