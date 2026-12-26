import type { Launch } from "@/api/models";
import { initialProps } from "@/widget/initial-props";

import { launchDay } from "./format";
import { isStale, launchSubtitle, launchTitle, nextLaunch, parseTime, windowLasts, windowOpening } from "./launches";

/** Every line of the widget, already in words. An empty one is left out. */
export interface WidgetProps {
	title: string;
	subtitle: string;
	/** Says when the time is a launch window opening rather than liftoff. */
	label: string;
	date: string;
	time: string;
	/** Where a tap leads. */
	url: string;
}

export interface WidgetEntry {
	date: Date;
	props: WidgetProps;
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** The furthest any time zone runs behind UTC, so a date that ended this long ago in UTC is over everywhere. */
const behindUtc = 12 * 60 * 60_000;

/**
 * When the date of a launch that has no time at all is over everywhere, or undefined if that can't be told.
 *
 * It's read from `date_str`, which names a day ("Jan 09") or something vaguer ("Jan", "Q1 2027") that lasts until
 * the period ends. `sort_date` only picks the year, as where in a vague period it falls isn't documented.
 */
export function dateOver(launch: Launch): number | undefined {
	if ([launch.t0, launch.win_open, launch.win_close].some((value) => parseTime(value) !== undefined))
		return undefined;

	const text = launch.date_str?.trim() ?? "";
	const [, name, day, monthYear] = /^([a-z]{3})[a-z]*(?: (\d{1,2}))?(?:,? (\d{4}))?$/i.exec(text) ?? [];
	const [, quarter, periodYear] = /^(?:q([1-4]) )?(\d{4})$/i.exec(text) ?? [];
	const month = name ? months.indexOf(name.toLowerCase()) : -1;

	let end: (year: number) => number;
	if (month >= 0) end = (year) => (day ? Date.UTC(year, month, Number(day) + 1) : Date.UTC(year, month + 1, 1));
	else if (periodYear) end = (year) => Date.UTC(year, quarter ? Number(quarter) * 3 : 12, 1);
	else return undefined;

	const written = Number(monthYear ?? periodYear);
	if (written) return end(written) + behindUtc;
	if (!launch.sort_date) return undefined;
	const sorted = Number(launch.sort_date) * 1000;
	const year = new Date(sorted).getUTCFullYear();
	const [nearest] = [year - 1, year, year + 1].map(end).sort((a, b) => Math.abs(a - sorted) - Math.abs(b - sorted));
	return nearest + behindUtc;
}

// A new formatter each time, as one keeps the time zone it was created with. The zone is named, so that the
// time still reads correctly if the phone travels before the widget is next written.
const formatClock = (timestamp: number) =>
	new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(timestamp);

/**
 * What the widget should say at `now`. There's no countdown, as nothing would keep it ticking. A launch with
 * only a date is dropped once that is over, as the widget may not be written again for a long time.
 */
export function widgetProps(launches: Launch[], now: number): WidgetProps {
	const current = launches.filter((launch) => !isStale(launch, now) && !((dateOver(launch) ?? Infinity) <= now));
	const launch = nextLaunch(current, now);
	if (!launch) return { ...initialProps, date: "Open SpaceBits for the latest schedule" };

	const liftoff = parseTime(launch.t0);
	const opens = windowOpening(launch);
	const time = liftoff ?? opens;
	return {
		title: launchTitle(launch),
		subtitle: launchSubtitle(launch),
		label: opens === undefined ? "" : `Window ${opens > now ? "opens" : "opened"}`,
		date: launchDay(launch),
		time: time === undefined ? "Time TBD" : formatClock(time),
		url: `spacebits://launches/${launch.id}`,
	};
}

/**
 * What the widget should say from `now` on, with an entry for each moment the listed times and dates alone
 * change it, so that it moves on to the next launch without the app running.
 */
export function widgetTimeline(launches: Launch[], now: number): WidgetEntry[] {
	const moments = launches.flatMap((launch) => {
		const passes = parseTime(launch.t0 || launch.win_close);
		const opens = windowOpening(launch);
		return [passes, opens, opens === undefined ? undefined : opens + windowLasts, dateOver(launch)];
	});
	const upcoming = moments.filter((moment): moment is number => moment !== undefined && moment > now);

	const entries: WidgetEntry[] = [];
	for (const moment of [now, ...upcoming.sort((a, b) => a - b)]) {
		const props = widgetProps(launches, moment);
		const previous = entries.at(-1)?.props;
		if (JSON.stringify(props) !== JSON.stringify(previous)) entries.push({ date: new Date(moment), props });
	}
	return entries;
}
