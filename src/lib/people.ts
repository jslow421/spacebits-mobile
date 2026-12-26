import type { Person } from "@/api/models";

import { formatWhole } from "./format";

const dayMs = 24 * 60 * 60_000;

export interface Station {
	name: string;
	people: Person[];
}

/** Who is where, in the order the feed first names each station, with anyone unplaced last. */
export function byStation(people: Person[]): Station[] {
	const stations = new Map<string, Person[]>();
	for (const person of people) {
		const crew = stations.get(person.craft);
		if (crew) crew.push(person);
		else stations.set(person.craft, [person]);
	}
	return [...stations]
		.sort(([a], [b]) => Number(a === "Unknown") - Number(b === "Unknown"))
		.map(([craft, crew]) => ({ name: craft === "Unknown" ? "Elsewhere in orbit" : craft, people: crew }));
}

/** Whole days since the current flight launched, unless the launch is unknown or still ahead by this clock. */
export function daysOnFlight(person: Person, now: number): number | undefined {
	const launched = Date.parse(person.launched_at ?? "");
	return launched <= now ? Math.floor((now - launched) / dayMs) : undefined;
}

export const formatDays = (days: number) => `${formatWhole(days)} ${days === 1 ? "day" : "days"}`;

/** Holds a phrase on one line, so a narrow screen wraps between phrases rather than inside them. */
const unbroken = (phrase: string) => phrase.replaceAll(" ", "\u00a0");

/** What is known about a person beyond their name, a line for who they are and one for their time in space. */
export function personDetails(person: Person, now: number): string[] {
	const flight = daysOnFlight(person, now);
	const career = person.days_in_space;
	return [
		[person.agency, person.nationality].filter(Boolean).join(" · "),
		[
			flight !== undefined && `This flight: ${formatDays(flight)}`,
			// The total is as old as the snapshot, so a first flight could otherwise outrun it.
			typeof career === "number" && `Career: ${formatDays(Math.max(career, flight ?? 0))}`,
		]
			.filter((phrase) => typeof phrase === "string")
			.map(unbroken)
			.join("\u00a0· "),
	].filter(Boolean);
}
