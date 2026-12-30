// The old `/upcomingLaunches` schedule, kept only to look after reminders that earlier versions saved from it.
import type { LegacyLaunch, LegacyLaunchesResponse } from "@/api/models";

import { collectionTime, parseTime } from "./time";

/** The backend collects the schedule every 15 minutes, so a copy this old has missed several turns. */
const outdatedAfter = 2 * 60 * 60_000;

export function isLegacyLaunchesResponse(data: LegacyLaunchesResponse): boolean {
	const launches: unknown = data?.launches?.result;
	return Array.isArray(launches) && launches.every((launch) => typeof launch?.id === "number");
}

/** Whether the old schedule was collected too long ago to act on. One that doesn't say is taken as it is. */
export function isLegacyOutdated(collectedAt: string | undefined, now: number): boolean {
	const collected = collectionTime(collectedAt);
	return collected !== undefined && now - collected > outdatedAfter;
}

export function legacyTitle(launch: LegacyLaunch): string {
	const name = launch.name?.trim();
	if (name && name.toUpperCase() !== "TBD") return name;
	const provider = launch.provider?.name?.trim();
	return provider ? `${provider} mission` : "Mission TBD";
}

/** What the old schedule's alerts count back from: liftoff, or else when the window opens. */
export function legacyAnchor(launch: LegacyLaunch): { time: number; kind: "liftoff" | "window" } | undefined {
	const liftoff = parseTime(launch.t0);
	if (liftoff !== undefined) return { time: liftoff, kind: "liftoff" };
	const opens = parseTime(launch.win_open);
	return opens === undefined ? undefined : { time: opens, kind: "window" };
}
