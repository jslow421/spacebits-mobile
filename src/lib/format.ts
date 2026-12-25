import type { Launch } from "@/api/models";

import { parseTime } from "./launches";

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
export const formatUtc = (timestamp: number) => `${utc.format(timestamp)} UTC`;
export const formatWhole = (value: number) => wholeNumber.format(value);

export function launchDay(launch: Launch): string {
	const timestamp = parseTime(launch.t0);
	return timestamp === undefined
		? launch.date_str || "Date TBD"
		: formatLocal(timestamp, { weekday: "short", month: "short", day: "numeric" });
}

export function launchTime(launch: Launch): string {
	const timestamp = parseTime(launch.t0);
	return timestamp === undefined ? "Time TBD" : formatLocal(timestamp, { hour: "numeric", minute: "2-digit" });
}
