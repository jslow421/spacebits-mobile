import { formatDayAndTime } from "@/lib/format";
import type { PendingAlert } from "@/lib/reminders";

import { compass, formatDuration, minute } from "./feed";
import type { VisiblePass } from "./passes";

export const alertBefore = 10 * minute;
/** iOS holds 64 pending notifications in all, and launch reminders need some of them. */
export const alertLimit = 20;

const identifierPrefix = "iss-pass:";
/** A date this close can pass before the system accepts it. */
const leadTime = 5_000;
/** A newer trajectory shifts a pass by less than this. Separate passes are at least an orbit apart. */
export const samePassWithin = 5 * minute;

export interface PassAlert {
	identifier: string;
	fireAt: number;
	title: string;
	body: string;
	/** Changes when anything about the scheduled notification should. */
	signature: string;
}

export const isPassAlert = (identifier: string) => identifier.startsWith(identifierPrefix);
/** When the pass that an alert is for starts. */
export const alertPassStart = (identifier: string) => Number(identifier.slice(identifierPrefix.length));

export function passAlert({ start, peak, end }: VisiblePass, exact: boolean): PassAlert {
	// The search works in fractions of a millisecond, which a notification has no use for.
	const time = Math.round(start.time);
	const identifier = `${identifierPrefix}${time}`;
	const fireAt = time - alertBefore;
	const from = compass(start.azimuth);
	const to = compass(end.azimuth);
	// An inexact alarm can be late, when "in 10 minutes" would no longer be true.
	const title = exact ? "ISS pass in 10 minutes" : "ISS pass";
	const body = [
		`${formatDayAndTime(start.time)}: look ${from} first`,
		from === to ? `, and it stays in the ${to}.` : `, then it moves to the ${to}.`,
		` Peaks ${Math.round(peak.elevation)}° up, visible for ${formatDuration(end.time - start.time)}.`,
	].join("");
	return { identifier, fireAt, title, body, signature: JSON.stringify([fireAt, title, body, exact]) };
}

/** The alerts that can still be set, soonest first. */
export function upcomingAlerts(passes: VisiblePass[], now: number, exact: boolean): PassAlert[] {
	return passes
		.map((pass) => passAlert(pass, exact))
		.filter(({ fireAt }) => fireAt > now + leadTime)
		.slice(0, alertLimit);
}

interface PlanOptions {
	now: number;
	exact: boolean;
	/** Schedules everything again, for when the system may have dropped its alarms but kept its list. */
	rearm?: boolean;
}

/** Works out how to get from what the system holds to what the passes call for. Pass none to cancel all. */
export function planPassChanges(
	passes: VisiblePass[],
	pending: PendingAlert[],
	{ now, exact, rearm = false }: PlanOptions,
): { cancel: string[]; schedule: PassAlert[] } {
	const upcoming = upcomingAlerts(passes, now, exact);
	const wanted = new Map(upcoming.map((alert) => [alert.identifier, alert]));
	const due = passes.map((pass) => passAlert(pass, exact)).filter(({ fireAt }) => fireAt <= now + leadTime);
	const cancel: string[] = [];
	const current = new Set<string>();
	/** Passes too close to set an alert for that already have one. */
	const covered = new Set<PassAlert>();

	for (const held of pending) {
		if (!isPassAlert(held.identifier)) continue;
		const alert = wanted.get(held.identifier);
		if (alert && held.signature === alert.signature) {
			if (!rearm) current.add(held.identifier);
			continue;
		}
		// A pass whose alert can no longer be set keeps the one it has: an inexact alarm still waiting after its
		// time, or one whose time a newer trajectory has moved into the past. One that is still to come can't be
		// for a pass under way, because the tolerance is shorter than the warning.
		const pass = due.find(
			(other) => !covered.has(other) && Math.abs(other.fireAt - (held.fireAt ?? NaN)) < samePassWithin,
		);
		if (pass) covered.add(pass);
		else cancel.push(held.identifier);
	}

	return { cancel, schedule: upcoming.filter(({ identifier }) => !current.has(identifier)) };
}
