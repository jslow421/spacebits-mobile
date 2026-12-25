export interface Night {
	start: number;
	end: number;
}

/** From 18:00 to 06:00 local time. Before 06:00 that is the night that began the evening before. */
export function getLocalNight(now: number): Night {
	const local = new Date(now);
	const earlyMorning = local.getHours() < 6;
	const start = new Date(local);
	const end = new Date(local);
	// Change the local calendar boundaries so the UTC duration follows daylight saving changes.
	start.setDate(local.getDate() - Number(earlyMorning));
	start.setHours(18, 0, 0, 0);
	end.setDate(local.getDate() + Number(!earlyMorning));
	end.setHours(6, 0, 0, 0);
	return { start: start.getTime(), end: end.getTime() };
}
