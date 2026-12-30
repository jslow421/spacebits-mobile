import type { Launch } from "@/api/models";

/** Parses a time only if it is exact and zoned. A bare date can't drive a countdown. */
export function parseTime(value: string | null | undefined): number | undefined {
	if (!value || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
	const timestamp = Date.parse(value);
	return Number.isFinite(timestamp) ? timestamp : undefined;
}

/** The backend collects the schedule every 15 minutes, so a copy this old has missed several turns. */
const outdatedAfter = 2 * 60 * 60_000;

/** When the backend fetched the schedule, if it says. Not every engine parses long fractions of a second. */
export function collectionTime(collectedAt: string | undefined): number | undefined {
	return typeof collectedAt === "string" ? parseTime(collectedAt.replace(/\.\d+/, "")) : undefined;
}

/**
 * Whether the schedule was collected too long ago to act on. A cached copy ages too, so ask at the time of use.
 * One that doesn't say when it was collected is taken as it is.
 */
export function isScheduleOutdated(collectedAt: string | undefined, now: number): boolean {
	const collected = collectionTime(collectedAt);
	return collected !== undefined && now - collected > outdatedAfter;
}

/** When the launch window opens, for a launch that has no exact liftoff time yet. */
export function windowOpening(launch: Launch): number | undefined {
	return parseTime(launch.t0) === undefined ? parseTime(launch.win_open) : undefined;
}

export function launchTitle(launch: Launch): string {
	const name = launch.name?.trim();
	if (name && name.toUpperCase() !== "TBD") return name;
	const provider = launch.provider?.name?.trim();
	return provider ? `${provider} mission` : "Mission TBD";
}

export function launchSubtitle(launch: Launch): string {
	return [launch.vehicle?.name, launch.provider?.name].filter(Boolean).join(" · ") || "Vehicle TBD";
}

export function launchSite(launch: Launch): string | undefined {
	const { name, location } = launch.pad ?? {};
	return [name, location?.name, location?.state_name, location?.country].filter(Boolean).join(", ") || undefined;
}

export function launchDescriptions(launch: Launch): string[] {
	const texts = [
		launch.launch_description,
		launch.mission_description,
		...(launch.missions ?? []).map((mission) => mission.description),
	];
	return [...new Set(texts.map((text) => text?.trim()).filter((text): text is string => Boolean(text)))];
}

export function hasPassed(launch: Launch, now: number): boolean {
	// Without a liftoff time, a launch can still happen until its window closes.
	const time = parseTime(launch.t0 || launch.win_close);
	return time !== undefined && time <= now;
}

/** Picks the launch to feature: the earliest by sort date still to come, or else the first in the feed. */
export function nextLaunch(launches: Launch[], now: number): Launch | undefined {
	const upcoming = launches.filter((launch) => !hasPassed(launch, now));
	const dated = upcoming
		.filter((launch) => launch.sort_date)
		.sort((a, b) => Number(a.sort_date) - Number(b.sort_date));
	return dated[0] ?? upcoming[0];
}

/** How long a window with no closing time is taken to stay open. */
export const windowLasts = 24 * 60 * 60_000;

/** A window with no closing time counts as over a day after it opened, as it does for the bells. */
export function isStale(launch: Launch, now: number): boolean {
	const opens = windowOpening(launch);
	return !launch.win_close && opens !== undefined && opens <= now - windowLasts;
}

/**
 * The launches that could still go before `end`, soonest first. A launch with neither a liftoff time nor a
 * window can't be placed, whatever its date says.
 */
export function launchesBefore(launches: Launch[], end: number, now: number): Launch[] {
	return launches
		.flatMap((launch) => {
			const time = parseTime(launch.t0) ?? windowOpening(launch);
			if (time === undefined || time >= end || hasPassed(launch, now) || isStale(launch, now)) return [];
			return [{ launch, time }];
		})
		.sort((a, b) => a.time - b.time)
		.map(({ launch }) => launch);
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
