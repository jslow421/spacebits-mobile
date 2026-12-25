import type { Launch } from "@/api/models";

import { formatDayAndTime } from "./format";
import { launchTitle, parseTime, windowOpening } from "./launches";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export const offsets = [
	{ key: "24h", before: day, label: "24 hours" },
	{ key: "1h", before: hour, label: "1 hour" },
	{ key: "10m", before: 10 * minute, label: "10 minutes" },
] as const;

export type OffsetKey = (typeof offsets)[number]["key"];

/** The time that alerts count back from, and what happens at it. */
export interface Anchor {
	time: number;
	kind: "liftoff" | "window";
}

/** A launch with its bell on. Kept whole, so that alerts survive the launch leaving the feed. */
export interface Followed {
	id: number;
	title: string;
	/** Missing until the provider announces a time. */
	anchor?: Anchor;
	/** When the feed last listed it. */
	seenAt: number;
	/** The schedule has gone past its time without it, so that time no longer holds. */
	moved?: boolean;
}

export interface Alert {
	identifier: string;
	launchId: number;
	offset: OffsetKey;
	fireAt: number;
	anchor: Anchor;
	title: string;
	body: string;
	/** Changes when anything about the scheduled notification should. */
	signature: string;
}

/** What is known about a notification that the system is already holding. */
export interface PendingAlert {
	identifier: string;
	fireAt?: number;
	signature?: string;
}

const identifierPrefix = "launch-reminder:";
/** A date this close can pass before the system accepts it. */
const leadTime = 5_000;
/** Long enough for a launch that slipped to turn up again with its new time. */
const forgetPassedAfter = 28 * day;
const forgetUnseenAfter = 90 * day;

export function launchAnchor(launch: Launch): Anchor | undefined {
	const liftoff = parseTime(launch.t0);
	if (liftoff !== undefined) return { time: liftoff, kind: "liftoff" };
	const opens = windowOpening(launch);
	return opens === undefined ? undefined : { time: opens, kind: "window" };
}

export function follow(launch: Launch, seenAt: number): Followed {
	return { id: launch.id, title: launchTitle(launch), anchor: launchAnchor(launch), seenAt };
}

/** How far into the future the response reaches. For comparing only: alerts are never set from a sort date. */
function scheduleEnd(launches: Launch[]): number {
	return Math.max(...launches.map(({ sort_date }) => (sort_date ? Number(sort_date) * 1000 : NaN)).filter(isFinite));
}

/**
 * Brings followed launches up to date with a successful feed response. The feed holds the next few launches
 * in order, so one that is missing although its time is before the last of them has moved or been pulled.
 * One that is later than all of them may just not fit, and stays as it was.
 */
export function updateFollowed(followed: Followed[], launches: Launch[], loadedAt: number): Followed[] {
	const byId = new Map(launches.map((launch) => [launch.id, launch]));
	const end = scheduleEnd(launches);
	return followed.map((entry) => {
		const launch = byId.get(entry.id);
		if (launch) return follow(launch, loadedAt);
		// A time that has passed says nothing: launches leave the feed once they have flown.
		const time = entry.anchor?.time;
		return time !== undefined && time > loadedAt && time < end ? { ...entry, moved: true } : entry;
	});
}

/**
 * Forgets launches that are well past. Ones without a time that still holds, because none was announced or
 * the launch moved, are forgotten only after months out of the feed.
 */
export function pruneFollowed(followed: Followed[], now: number): Followed[] {
	return followed.filter(({ anchor, moved, seenAt }) =>
		anchor && !moved ? anchor.time > now - forgetPassedAfter : seenAt > now - forgetUnseenAfter,
	);
}

function alertBody({ kind, time }: Anchor, before: string, exact: boolean): string {
	const at = formatDayAndTime(time);
	// An inexact alarm can be late, when "in 10 minutes" would no longer be true.
	if (!exact) return kind === "liftoff" ? `Liftoff is scheduled for ${at}.` : `The launch window opens ${at}.`;
	const event = kind === "liftoff" ? "Liftoff is scheduled" : "The launch window opens";
	return `${event} in ${before}: ${at}.`;
}

/** Every alert for a launch, including ones whose time has gone by. */
export function alertsFor({ id, title, anchor, moved }: Followed, exact: boolean): Alert[] {
	if (!anchor || moved) return [];
	return offsets.map(({ key, before, label }) => {
		const fireAt = anchor.time - before;
		const body = alertBody(anchor, label, exact);
		return {
			identifier: `${identifierPrefix}${id}:${key}`,
			launchId: id,
			offset: key,
			fireAt,
			anchor,
			title,
			body,
			// Exact timing is fixed when a notification is scheduled, so gaining it has to schedule again.
			signature: JSON.stringify([fireAt, title, body, exact]),
		};
	});
}

export function offsetOf(identifier: string): OffsetKey | undefined {
	if (!identifier.startsWith(identifierPrefix)) return undefined;
	return offsets.find(({ key }) => identifier.endsWith(`:${key}`))?.key;
}

interface PlanOptions {
	now: number;
	exact: boolean;
	/** Schedules everything again, for when the system may have dropped its alarms but kept its list. */
	rearm?: boolean;
}

/** Works out how to get from what the system holds to what the followed launches call for. */
export function planChanges(
	followed: Followed[],
	pending: PendingAlert[],
	{ now, exact, rearm = false }: PlanOptions,
): { cancel: string[]; schedule: Alert[] } {
	const wanted = new Map(followed.flatMap((entry) => alertsFor(entry, exact)).map((a) => [a.identifier, a]));
	const isFuture = (alert: Alert) => alert.fireAt > now + leadTime;
	const cancel: string[] = [];
	const current = new Set<string>();

	for (const held of pending) {
		if (!held.identifier.startsWith(identifierPrefix)) continue;
		const alert = wanted.get(held.identifier);
		// An inexact alarm can still be waiting after its time, so only a changed time removes one that is due.
		const matches = alert && (isFuture(alert) ? held.signature === alert.signature : held.fireAt === alert.fireAt);
		if (!matches) cancel.push(held.identifier);
		else if (!rearm) current.add(held.identifier);
	}

	const schedule = [...wanted.values()].filter((alert) => isFuture(alert) && !current.has(alert.identifier));
	return { cancel, schedule };
}
