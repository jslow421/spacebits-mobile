import type { Launch } from "@/api/models";
import { initialProps } from "@/widget/initial-props";

import { formatStamp, launchDay } from "./format";
import {
	collectionTime,
	isScheduleOutdated,
	launchSubtitle,
	launchTitle,
	liftoffTime,
	nextLaunch,
	outdatedAt,
	parseTime,
	periodEnd,
	statusLabel,
} from "./launches";

/** Every line of the widget, already in words. An empty one is left out. */
export interface WidgetProps {
	title: string;
	subtitle: string;
	/** The launch's status, or that the schedule may be out of date. */
	label: string;
	date: string;
	time: string;
	/** Where a tap leads. */
	url: string;
	/** Credits the data, and on Android says how old it is. */
	footer: string;
}

export interface WidgetEntry {
	date: Date;
	props: WidgetProps;
}

interface Options {
	/** Says when the schedule was collected, for a widget that can't change by itself once it goes out of date. */
	isStamped?: boolean;
}

// A new formatter each time, as one keeps the time zone it was created with. The zone is named, so that the
// time still reads correctly if the phone travels before the widget is next written.
const formatClock = (timestamp: number) =>
	new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(timestamp);

/**
 * What the widget should say at `now`. There's no countdown, as nothing would keep it ticking. A launch is
 * dropped once its time or coarse date is over, as the widget may not be written again for a long time.
 */
export function widgetProps(
	launches: Launch[],
	updatedAt: string,
	now: number,
	{ isStamped = false }: Options = {},
): WidgetProps {
	const isOld = isScheduleOutdated(updatedAt, now);
	const collected = collectionTime(updatedAt);
	const footer =
		isStamped && collected !== undefined ? `The Space Devs · as of ${formatStamp(collected)}` : initialProps.footer;
	const launch = nextLaunch(launches, now);
	if (!launch) {
		const date =
			launches.length || isOld ? "Open SpaceBits for the latest schedule" : "No upcoming launches listed";
		return { ...initialProps, date, footer };
	}

	const liftoff = liftoffTime(launch);
	let label = statusLabel(launch);
	if (isOld) label = liftoff === undefined ? `${label} · old data` : "May be out of date";
	return {
		title: launchTitle(launch),
		subtitle: launchSubtitle(launch),
		label,
		date: launchDay(launch),
		time: liftoff === undefined ? "Time TBD" : formatClock(liftoff),
		url: `spacebits://launches/${launch.id}`,
		footer,
	};
}

/**
 * What the widget should say from `now` on, with an entry for each moment that time alone changes it, so that
 * it moves on to the next launch, and owns up to being old, without the app running.
 */
export function widgetTimeline(launches: Launch[], updatedAt: string, now: number): WidgetEntry[] {
	const moments = launches.flatMap((launch) => [liftoffTime(launch), parseTime(launch.net), periodEnd(launch)]);
	moments.push(outdatedAt(updatedAt));
	const upcoming = moments.filter((moment): moment is number => moment !== undefined && moment > now);

	const entries: WidgetEntry[] = [];
	for (const moment of [now, ...upcoming.sort((a, b) => a - b)]) {
		const props = widgetProps(launches, updatedAt, moment);
		const previous = entries.at(-1)?.props;
		if (JSON.stringify(props) !== JSON.stringify(previous)) entries.push({ date: new Date(moment), props });
	}
	return entries;
}
