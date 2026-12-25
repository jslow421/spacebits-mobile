import { formatDayAndTime } from "./format";
import { parseTime } from "./launches";
import type { PendingAlert } from "./reminders";

const hour = 60 * 60_000;
/** The same ages as the website: older than the first is out of date, older than the second is no use. */
const staleAfter = 36 * hour;
const expiredAfter = 7 * 24 * hour;
const kilometersPerAu = 149_597_870.7;

/** What the app reads of `/deep-space`. */
export interface DeepSpaceFeed {
	schemaVersion: 1;
	spacecraft: unknown[];
}

/** Where NASA/JPL Horizons puts a spacecraft at one moment. */
export interface Estimate {
	asOfUtc: string;
	distanceAu: number;
	/** How long a radio signal takes to cross that distance. */
	oneWayLightTimeSeconds: number;
}

export type Freshness = "current" | "stale" | "expired";

export function isDeepSpaceFeed(data: DeepSpaceFeed): boolean {
	return data?.schemaVersion === 1 && Array.isArray(data.spacecraft);
}

const isPositive = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0;

/** Voyager 1's estimate, if the feed holds a usable one. One dated after `now` isn't. */
export function voyagerEstimate({ spacecraft }: DeepSpaceFeed, now: number): Estimate | undefined {
	for (const entry of spacecraft) {
		const { id, estimate } = (entry ?? {}) as { id?: unknown; estimate?: Partial<Estimate> | null };
		if (id !== "voyager-1" || !estimate) continue;
		const { asOfUtc, distanceAu, oneWayLightTimeSeconds } = estimate;
		const asOf = typeof asOfUtc === "string" ? parseTime(asOfUtc) : undefined;
		if (asOf !== undefined && asOf <= now && isPositive(distanceAu) && isPositive(oneWayLightTimeSeconds)) {
			return estimate as Estimate;
		}
	}
	return undefined;
}

export function freshnessOf({ asOfUtc }: Estimate, now: number): Freshness {
	const age = now - Date.parse(asOfUtc);
	if (age > expiredAfter) return "expired";
	return age > staleAfter ? "stale" : "current";
}

export const kilometers = (au: number) => au * kilometersPerAu;

export function formatSignalTime(seconds: number): string {
	const total = Math.round(seconds / 60);
	const hours = Math.floor(total / 60);
	const minutes = total % 60;
	return `${hours} ${hours === 1 ? "hour" : "hours"} ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

/** A simulated signal. Nothing is transmitted: it is only two times. */
export interface Ping {
	sentAt: number;
	arrivesAt: number;
}

/** How far the phone's clock may be put back after sending, before the ping stops making sense. */
const clockSkew = 5 * 60_000;

/** Sent while the clock was set ahead. Waiting for it to arrive could take any length of time. */
export const isFromTheFuture = ({ sentAt }: Ping, now: number) => sentAt > now + clockSkew;

const identifierPrefix = "voyager-ping:";
/** A date this close can pass before the system accepts it. */
export const leadTime = 5_000;

export const isPingAlert = (identifier: string) => identifier.startsWith(identifierPrefix);
export const pingIdentifier = ({ sentAt }: Ping) => `${identifierPrefix}${sentAt}`;

export function pingAlert(ping: Ping, exact: boolean) {
	const fireAt = ping.arrivesAt;
	// An inexact alarm can be late, so this says when the ping arrived and nothing about now.
	const title = "Your Voyager 1 ping has arrived";
	const body = `The simulated signal got there ${formatDayAndTime(fireAt)}. Nothing was really transmitted.`;
	return {
		identifier: pingIdentifier(ping),
		fireAt,
		title,
		body,
		// Exact timing is fixed when a notification is scheduled, so gaining it has to schedule again.
		signature: JSON.stringify([fireAt, title, body, exact]),
	};
}

interface PlanOptions {
	now: number;
	exact: boolean;
	/** Schedules again, for when the system may have dropped its alarms but kept its list. */
	rearm?: boolean;
}

/** Works out how to get from what the system holds to the one alert the ping calls for, if any. */
export function planPingChanges(
	ping: Ping | undefined,
	pending: PendingAlert[],
	{ now, exact, rearm = false }: PlanOptions,
) {
	const wanted = ping && pingAlert(ping, exact);
	const isFuture = wanted !== undefined && wanted.fireAt > now + leadTime;
	const cancel: string[] = [];
	let isCurrent = false;

	for (const held of pending) {
		if (!isPingAlert(held.identifier)) continue;
		// An inexact alarm can still be waiting after its time, so one that is due stays.
		const matches =
			held.identifier === wanted?.identifier &&
			(isFuture ? held.signature === wanted.signature : held.fireAt === wanted.fireAt);
		if (!matches) cancel.push(held.identifier);
		else if (!rearm) isCurrent = true;
	}

	return { cancel, schedule: isFuture && !isCurrent ? wanted : undefined };
}
