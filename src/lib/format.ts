import type { Launch } from "@/api/models";

import { parseTime, windowOpening } from "./launches";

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
export const formatDate = (timestamp: number) =>
	formatLocal(timestamp, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export const formatUtc = (timestamp: number) => `${utc.format(timestamp)} UTC`;
export const formatWhole = (value: number) => wholeNumber.format(value);

/** How long ago something was, roughly: in whole hours, or in days from two days on. For two hours or more. */
export function formatAge(age: number): string {
	const hours = Math.floor(age / 3_600_000);
	return hours < 48 ? `${hours} hours ago` : `${formatWhole(Math.floor(hours / 24))} days ago`;
}

export function launchDay(launch: Launch): string {
	const timestamp = parseTime(launch.t0) ?? windowOpening(launch);
	return timestamp === undefined
		? launch.date_str || "Date TBD"
		: formatLocal(timestamp, { weekday: "short", month: "short", day: "numeric" });
}

const formatClock = (timestamp: number) => formatLocal(timestamp, { hour: "numeric", minute: "2-digit" });

/** The day and time in full, as far as they are known. */
export function launchWhen(launch: Launch, now: number): string {
	const opens = windowOpening(launch);
	if (opens !== undefined) return `Window ${opens > now ? "opens" : "opened"} ${formatDayAndTime(opens)}`;
	return `${launchDay(launch)} · ${launchTime(launch, now)}`;
}

/** The liftoff time, or else when the window opens, marked so that it isn't read as liftoff. */
export function launchTime(launch: Launch, now: number): string {
	const liftoff = parseTime(launch.t0);
	if (liftoff !== undefined) return formatClock(liftoff);
	const opens = windowOpening(launch);
	if (opens === undefined) return "Time TBD";
	return `${opens > now ? "Opens" : "Opened"} ${formatClock(opens)}`;
}
