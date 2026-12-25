import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { issFeed } from "@/api/feeds";
import { isPassAlert, planPassChanges, upcomingAlerts } from "@/lib/iss/alerts";
import { minute, timeSegments, utcMillis, type IssFeed } from "@/lib/iss/feed";
import type { Coordinates } from "@/lib/iss/location";
import { passSearchStart, searchPasses, yieldToApp, type VisiblePass } from "@/lib/iss/passes";
import {
	attempt,
	cancelAlert,
	ensureChannel,
	getPending,
	hasExactTiming,
	hasPermission,
	isChannelOff,
	passChannel,
	remindersSupported,
	scheduleAt,
} from "@/reminders/notifications";

const storageKey = "spacebits.iss-passes";
/** How old the last download may get before the background or a return to the app fetches it again. */
export const refetchAfter = 6 * 60 * minute;

/** Which NASA trajectory passes were worked out from, and how far it reaches. */
export interface Trajectory {
	generatedAt: number;
	validFrom: number;
	validUntil: number;
}

export interface Forecast {
	place: Coordinates;
	passes: VisiblePass[];
	trajectory: Trajectory;
	/** When the app last downloaded this trajectory. */
	loadedAt: number;
}

/** What is kept on the phone. The place goes no further. */
interface Saved {
	place?: Coordinates;
	alertsOn: boolean;
	/** Only ever for the saved place. */
	forecast?: Forecast;
}

export interface IssState extends Saved {
	isLoaded: boolean;
	/** Storage couldn't be read, which is not the same as nothing being saved. */
	unreadable: boolean;
	isCalculating: boolean;
	/** The last calculation threw. `forecast` still holds the one before, if there was one. */
	failed: boolean;
	/** Fire times of the alerts the system is holding. Missing until they have been checked. */
	held?: number[];
	/** Fire times of alerts that should be held and aren't. */
	missing: number[];
	permitted: boolean;
	exact: boolean;
	/** The Android notification channel for passes has been turned off. */
	channelOff: boolean;
}

const initialState: IssState = {
	isLoaded: false,
	unreadable: false,
	alertsOn: false,
	isCalculating: false,
	failed: false,
	missing: [],
	permitted: true,
	exact: true,
	channelOff: false,
};

let state = initialState;
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();
/** Whether this run of the app has handed every alert to the system again. */
let armed = false;
/** Goes up to abandon the calculation in progress. */
let latest = 0;
let running: { key: string; result: Promise<boolean> } | undefined;
const listeners = new Set<() => void>();

function update(changes: Partial<IssState>) {
	state = { ...state, ...changes };
	listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export const getIssState = () => state;

export function useIssState(): IssState {
	return useSyncExternalStore(subscribe, getIssState, getIssState);
}

const samePlace = (a: Coordinates, b: Coordinates) => a.latitude === b.latitude && a.longitude === b.longitude;

const sameTrajectory = (a: Trajectory, b: Trajectory) =>
	a.generatedAt === b.generatedAt && a.validFrom === b.validFrom && a.validUntil === b.validUntil;

const isPlace = (value: unknown): value is Coordinates => {
	const { latitude, longitude } = (value ?? {}) as Partial<Coordinates>;
	return typeof latitude === "number" && typeof longitude === "number";
};

/** Anything that makes no sense is dropped: a place is quickly entered again, and passes worked out again. */
function parse(stored: string | null): Saved {
	let value: Partial<Saved> = {};
	try {
		value = (JSON.parse(stored ?? "null") ?? {}) as Partial<Saved>;
	} catch (error) {
		if (__DEV__) console.warn(error);
	}
	const { place, alertsOn, forecast } = value;
	if (!isPlace(place)) return { alertsOn: false };
	const usable =
		forecast &&
		isPlace(forecast.place) &&
		samePlace(forecast.place, place) &&
		Array.isArray(forecast.passes) &&
		forecast.passes.every((pass) => pass?.start && pass.peak && pass.end) &&
		typeof forecast.trajectory?.validUntil === "number";
	return { place, alertsOn: alertsOn === true, forecast: usable ? forecast : undefined };
}

/** Reads what was saved, once. A failed read is tried again. */
export function loadIss(): Promise<void> {
	loading ??= AsyncStorage.getItem(storageKey)
		.then((stored) => update({ isLoaded: true, unreadable: false, ...parse(stored) }))
		.catch((error: unknown) => {
			loading = undefined;
			update({ unreadable: true });
			throw error;
		});
	return loading;
}

function save() {
	const { place, alertsOn, forecast } = state;
	return AsyncStorage.setItem(storageKey, JSON.stringify({ place, alertsOn, forecast } satisfies Saved));
}

async function reconcile() {
	await loadIss();
	const wanted = () => (state.alertsOn ? (state.forecast?.passes ?? []) : []);
	// Nothing about permissions matters while the alerts are off.
	const [exact, permitted, channelOff] = state.alertsOn
		? await Promise.all([hasExactTiming(), hasPermission(), isChannelOff(passChannel)])
		: [state.exact, state.permitted, state.channelOff];
	const pending = await getPending();
	// The passes are read after the waits above, so a change made meanwhile counts.
	const passes = wanted();
	const { cancel, schedule } = planPassChanges(passes, pending, { now: Date.now(), exact, rearm: !armed });
	let complete = true;
	for (const identifier of cancel) complete = (await attempt(() => cancelAlert(identifier))) && complete;
	// Only once there is something to put in it, so people who never turn alerts on get no channel.
	if (schedule.length) await attempt(() => ensureChannel(passChannel));
	for (const { identifier, title, body, fireAt, signature } of schedule) {
		const notice = { identifier, title, body, fireAt, data: { signature } };
		complete = (await attempt(() => scheduleAt(notice, passChannel))) && complete;
	}
	armed ||= complete;

	const held = (await getPending()).filter(({ identifier }) => isPassAlert(identifier));
	const identifiers = new Set(held.map(({ identifier }) => identifier));
	update({
		exact,
		permitted,
		channelOff,
		held: held.flatMap(({ fireAt }) => (fireAt ? [fireAt] : [])),
		missing: upcomingAlerts(passes, Date.now(), exact)
			.filter(({ identifier }) => !identifiers.has(identifier))
			.map(({ fireAt }) => fireAt),
	});
}

/**
 * Makes the scheduled notifications match the saved passes. Runs are queued, so two can't interleave.
 * Resolves to false if this one failed.
 */
export function syncPassAlerts(): Promise<boolean> {
	if (!remindersSupported()) return Promise.resolve(true);
	const result = queue.then(reconcile).then(
		() => true,
		(error: unknown) => {
			if (__DEV__) console.warn(error);
			return false;
		},
	);
	queue = result;
	return result;
}

class Abandoned extends Error {}

function abandon() {
	latest += 1;
	running = undefined;
}

async function calculate(feed: IssFeed, place: Coordinates, trajectory: Trajectory, loadedAt: number) {
	const run = latest;
	update({ isCalculating: true, failed: false });
	const started = Date.now();
	try {
		const passes = await searchPasses(timeSegments(feed), place, passSearchStart(started), {
			pause: async () => {
				await yieldToApp();
				if (run !== latest) throw new Abandoned();
			},
		});
		if (run !== latest) return true;
		if (__DEV__) console.log(`ISS pass search took ${Date.now() - started} ms and found ${passes.length} passes`);
		update({ forecast: { place, passes, trajectory, loadedAt }, isCalculating: false });
		await attempt(save);
		return await syncPassAlerts();
	} catch (error) {
		if (error instanceof Abandoned) return true;
		if (__DEV__) console.warn(error);
		if (run === latest) update({ isCalculating: false, failed: true });
		return false;
	}
}

/**
 * Works out passes again if the loaded trajectory or the place has changed since they last were.
 * Resolves to false if that failed.
 */
export async function updateForecast(): Promise<boolean> {
	if (!(await attempt(loadIss))) return false;
	const { data, loadedAt } = issFeed.getState();
	const { place, forecast } = state;
	if (!place || !data || !loadedAt) return true;
	const trajectory = {
		generatedAt: utcMillis(data.sourceGeneratedAtUtc),
		validFrom: utcMillis(data.validFromUtc),
		validUntil: utcMillis(data.validUntilUtc),
	};
	if (forecast && sameTrajectory(forecast.trajectory, trajectory)) {
		if (loadedAt > forecast.loadedAt) {
			update({ forecast: { ...forecast, loadedAt }, failed: false });
			await attempt(save);
		}
		return true;
	}
	const key = JSON.stringify([place, trajectory]);
	if (running?.key === key) return running.result;
	abandon();
	const result = calculate(data, place, trajectory, loadedAt).finally(() => {
		if (running?.result === result) running = undefined;
	});
	running = { key, result };
	return result;
}

/** Saves a viewing place, or none. Resolves to false if the change applies now but couldn't be saved. */
export async function setPlace(place?: Coordinates): Promise<boolean> {
	await loadIss();
	if (place && state.place && samePlace(place, state.place)) return true;
	abandon();
	update({
		place,
		// Clearing the place turns the alerts off too, as there is nothing left to have a switch for.
		alertsOn: Boolean(place) && state.alertsOn,
		forecast: undefined,
		isCalculating: false,
		failed: false,
		held: undefined,
		missing: [],
	});
	const saved = attempt(save);
	// Cancels the alerts for the old place straight away.
	void syncPassAlerts();
	if (place) {
		const ready = issFeed.getState().data ? Promise.resolve() : issFeed.refresh();
		void ready.then(updateForecast);
	}
	return saved;
}

/** Resolves to false if the change applies now but couldn't be saved. */
export async function setAlertsOn(alertsOn: boolean): Promise<boolean> {
	await loadIss();
	// The place may have been cleared while the permission prompt was up.
	update({ alertsOn: alertsOn && Boolean(state.place), held: undefined, missing: [] });
	const saved = attempt(save);
	void syncPassAlerts();
	return saved;
}

/** Calculates after each successful load of the trajectory, and checks the alerts. */
export function watchIssFeed(): () => void {
	let seen: number | undefined;
	function check() {
		const { loadedAt, failed } = issFeed.getState();
		if (!loadedAt || failed || loadedAt === seen) return;
		seen = loadedAt;
		void updateForecast().then(syncPassAlerts);
	}
	const unsubscribe = issFeed.subscribe(check);
	check();
	return unsubscribe;
}

/** For tests: forgets everything held in memory, as restarting the app would. */
export function restartIss() {
	abandon();
	state = initialState;
	loading = undefined;
	queue = Promise.resolve();
	armed = false;
}
