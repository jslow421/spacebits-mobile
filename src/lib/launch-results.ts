import type { LaunchResult } from "@/api/models";

export type OutcomeTone = "good" | "bad" | "open";

interface Outcome {
	label: string;
	tone: OutcomeTone;
}

const awaiting: Outcome = { label: "Awaiting result", tone: "open" };
const outcomes = new Map<string, Outcome>([
	["success", { label: "Success", tone: "good" }],
	["partial_failure", { label: "Partial failure", tone: "bad" }],
	["failure", { label: "Failure", tone: "bad" }],
	["in_flight", { label: "In flight", tone: "open" }],
	["unconfirmed", awaiting],
]);

/** How a launch went. A value this version doesn't know is not taken for a result. */
export function launchOutcome(value: string): Outcome {
	return outcomes.get(value) ?? awaiting;
}

export function resultTitle(result: LaunchResult): string {
	return result.mission?.trim() || result.name;
}

export function resultSubtitle(result: LaunchResult): string {
	return [result.vehicle, result.provider].filter(Boolean).join(" · ");
}

export function resultSite(result: LaunchResult): string {
	return [result.pad, result.location].filter(Boolean).join(", ");
}

/** Results are collected hourly, so ones much older than that may be missing launches. */
export function isOutdated(collectedAt: number, now: number): boolean {
	return now - collectedAt > 3 * 60 * 60_000;
}
