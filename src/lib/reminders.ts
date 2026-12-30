import type { Launch, LegacyLaunch } from "@/api/models";

import { formatDayAndTime } from "./format";
import { hasPassed, launchTitle, liftoffTime, parseTime } from "./launches";
import { legacyAnchor, legacyTitle } from "./legacy-launches";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export const offsets = [
	{ key: "24h", before: day, label: "24 hours" },
	{ key: "1h", before: hour, label: "1 hour" },
	{ key: "10m", before: 10 * minute, label: "10 minutes" },
] as const;

export type OffsetKey = (typeof offsets)[number]["key"];

/** The time that alerts count back from, and what happens at it. Only the old schedule's can be a window. */
export interface Anchor {
	time: number;
	kind: "liftoff" | "window";
}

/** A Launch Library UUID, or a numeric ID from the old schedule. */
export type ReminderId = string | number;

/** A launch with its bell on. Kept whole, so that alerts survive the launch leaving the feed. */
export interface Followed<Id extends ReminderId = ReminderId> {
	id: Id;
	title: string;
	/** Missing until a time is confirmed. */
	anchor?: Anchor;
	/** When the feed last listed it. */
	seenAt: number;
	/** The schedule has gone past its time without it, so that time no longer holds. */
	moved?: boolean;
	/** The old schedule can no longer be checked, so no alerts are set from it. */
	paused?: boolean;
	/** When the old schedule first gave an answer that was no use, with no good one since. */
	failingSince?: number;
	/** The old reminder that this one takes the place of, until that has been removed. */
	replaces?: number;
}

export interface Alert {
	identifier: string;
	launchId: ReminderId;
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

/** What a schedule says about its launches. */
export interface Listing<Id extends ReminderId> {
	launches: { entry: Followed<Id>; passed: boolean }[];
	/** How far into the future it reaches. For comparing only: alerts are never set from it. */
	end: number;
}

const identifierPrefix = "launch-reminder:";
/** A date this close can pass before the system accepts it. */
const leadTime = 5_000;
/** Long enough for a launch that slipped to turn up again with its new time. */
const forgetPassedAfter = 28 * day;
const forgetUnseenAfter = 90 * day;
/** How long the old schedule can be failing before its alerts stop being trusted. */
const pauseAfter = day;

export function launchAnchor(launch: Launch): Anchor | undefined {
	const liftoff = liftoffTime(launch);
	return liftoff === undefined ? undefined : { time: liftoff, kind: "liftoff" };
}

export function follow(launch: Launch, seenAt: number): Followed<string> {
	return { id: launch.id, title: launchTitle(launch), anchor: launchAnchor(launch), seenAt };
}

const latest = (times: (number | undefined)[]) =>
	Math.max(...times.filter((time): time is number => time !== undefined && Number.isFinite(time)));

export function listing(launches: Launch[], seenAt: number): Listing<string> {
	return {
		launches: launches.map((launch) => ({ entry: follow(launch, seenAt), passed: hasPassed(launch, seenAt) })),
		end: latest(launches.map(({ net }) => parseTime(net))),
	};
}

export function legacyListing(launches: LegacyLaunch[], seenAt: number): Listing<number> {
	return {
		launches: launches.map((launch) => ({
			entry: { id: launch.id, title: legacyTitle(launch), anchor: legacyAnchor(launch), seenAt },
			// The old schedule keeps the time on a launch after it has passed.
			passed: false,
		})),
		end: latest(launches.map(({ sort_date }) => (sort_date ? Number(sort_date) * 1000 : undefined))),
	};
}

/**
 * Brings followed launches up to date with a successful response. A schedule holds the next launches in order,
 * so one that is missing although its time is before the last of them has moved or been pulled. One that is
 * later than all of them may just not fit, and stays as it was.
 */
export function updateFollowed<Id extends ReminderId>(
	followed: Followed<Id>[],
	{ launches, end }: Listing<Id>,
	loadedAt: number,
): Followed<Id>[] {
	const byId = new Map(launches.map((launch) => [launch.entry.id, launch]));
	return followed.map((entry) => {
		const launch = byId.get(entry.id);
		const time = entry.anchor?.time;
		if (launch) {
			// Once a time has passed the schedule stops confirming it, which is no reason to forget when it was.
			const anchor = launch.entry.anchor ?? (launch.passed && time! <= loadedAt ? entry.anchor : undefined);
			return { ...launch.entry, anchor, replaces: entry.replaces };
		}
		// A time that has passed says nothing: launches leave the feed once they have flown.
		return time !== undefined && time > loadedAt && time < end ? { ...entry, moved: true } : entry;
	});
}

/**
 * Records an answer from the old schedule that was no use. Once they have been seen for a day, with no good one
 * between, its times are no longer trusted. One alone never is enough, however long ago the schedule was last
 * read. The follows are kept.
 */
export function noteBadAnswer(followed: Followed<number>[], seenAt: number): Followed<number>[] {
	return followed.map((entry) => {
		const failingSince = entry.failingSince ?? seenAt;
		return { ...entry, failingSince, paused: seenAt - failingSince >= pauseAfter || entry.paused };
	});
}

/**
 * Forgets launches that are well past. Ones without a time that still holds, because none was announced or
 * the launch moved, are forgotten only after months out of the feed.
 */
export function pruneFollowed<Id extends ReminderId>(followed: Followed<Id>[], now: number): Followed<Id>[] {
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
export function alertsFor({ id, title, anchor, moved, paused }: Followed, exact: boolean): Alert[] {
	if (!anchor || moved || paused) return [];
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
