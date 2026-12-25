import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { launchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import {
	follow,
	offsetOf,
	planChanges,
	pruneFollowed,
	updateFollowed,
	type Followed,
	type OffsetKey,
} from "@/lib/reminders";

import {
	cancelAlert,
	ensureChannel,
	getPending,
	hasExactTiming,
	hasPermission,
	isChannelOff,
	remindersSupported,
	scheduleAlert,
	type HeldAlert,
} from "./notifications";

const storageKey = "spacebits.launch-reminders";
/** Where a saved list that couldn't be read is kept, once it has to be replaced. */
const unreadableKey = `${storageKey}.unreadable`;
/** A response older than this may be left over from before the app was put away. */
const recentFor = 10 * 60_000;

export interface SetAlert {
	offset: OffsetKey;
	fireAt: number;
}

export interface ReminderState {
	isLoaded: boolean;
	followed: Followed[];
	/** Alerts the system is holding, by launch ID. A launch is missing until they have been checked. */
	alerts: Partial<Record<number, SetAlert[]>>;
	permitted: boolean;
	exact: boolean;
	/** The Android notification channel for reminders has been turned off. */
	channelOff: boolean;
}

const initialState: ReminderState = {
	isLoaded: false,
	followed: [],
	alerts: {},
	permitted: true,
	exact: true,
	channelOff: false,
};

let state = initialState;
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();
/** Whether this run of the app has handed every alert to the system again. */
let armed = false;
const listeners = new Set<() => void>();

function update(changes: Partial<ReminderState>) {
	state = { ...state, ...changes };
	listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export const getReminderState = () => state;

export function useReminders(): ReminderState {
	return useSyncExternalStore(subscribe, getReminderState, getReminderState);
}

/** The saved list is there but makes no sense, which is not the same as nothing being followed. */
export class UnreadableReminders extends Error {
	constructor(readonly stored: string) {
		super("The saved reminders can’t be read");
	}
}

function isEntry(value: unknown): value is Followed {
	const { id, title, anchor, seenAt } = (value ?? {}) as Partial<Followed>;
	return (
		typeof id === "number" &&
		typeof title === "string" &&
		typeof seenAt === "number" &&
		(anchor === undefined || typeof anchor?.time === "number")
	);
}

function parse(stored: string | null): Followed[] {
	if (stored === null) return [];
	let value: unknown;
	try {
		value = JSON.parse(stored);
	} catch {
		throw new UnreadableReminders(stored);
	}
	if (!Array.isArray(value) || !value.every(isEntry)) throw new UnreadableReminders(stored);
	return value;
}

/** Reads what was saved, once. A failed read is tried again, so it can't be taken for "nothing followed". */
export function loadReminders(): Promise<void> {
	loading ??= AsyncStorage.getItem(storageKey)
		.then((stored) => update({ isLoaded: true, followed: parse(stored) }))
		.catch((error: unknown) => {
			loading = undefined;
			throw error;
		});
	return loading;
}

const save = () => AsyncStorage.setItem(storageKey, JSON.stringify(state.followed));

/**
 * Replaces a saved list that can't be read, when the person presses a bell. The old value is kept, and
 * launches that still have alerts scheduled stay followed.
 */
export async function recoverReminders({ stored }: UnreadableReminders) {
	await AsyncStorage.setItem(unreadableKey, stored);
	const held = await getPending();
	// Another press may have got here first.
	if (state.isLoaded) return;
	const found = new Map<number, Followed>();
	for (const { identifier, launchId, title = "Launch", anchor } of held) {
		if (offsetOf(identifier) && launchId !== undefined && anchor) {
			found.set(launchId, { id: launchId, title, anchor, seenAt: Date.now() });
		}
	}
	loading = Promise.resolve();
	update({ isLoaded: true, followed: [...found.values()] });
	await attempt(save);
}

function summarize(held: HeldAlert[], followed: Followed[]): ReminderState["alerts"] {
	return Object.fromEntries(
		followed.map(({ id }) => [
			id,
			held
				.flatMap(({ identifier, launchId, fireAt }) => {
					const offset = offsetOf(identifier);
					return launchId === id && offset && fireAt ? [{ offset, fireAt }] : [];
				})
				.sort((a, b) => a.fireAt - b.fireAt),
		]),
	);
}

/** One refused notification shouldn't stop the rest. */
async function attempt(action: () => Promise<unknown>): Promise<boolean> {
	try {
		await action();
		return true;
	} catch (error) {
		if (__DEV__) console.warn(error);
		return false;
	}
}

async function reconcile() {
	await loadReminders();
	const { data, loadedAt, failed } = launchesFeed.getState();
	const now = Date.now();
	// Only a response that has just arrived may move, cancel or forget anything. At start up and on resume
	// this runs before the refresh, when what is in memory, if anything, can be days old.
	if (data && loadedAt && !failed && now - loadedAt < recentFor) {
		const followed = updateFollowed(state.followed, data.launches.result, loadedAt);
		update({ followed: pruneFollowed(followed, now) });
	}
	// The alerts have to match what's on screen even when that can't be saved.
	await attempt(save);

	const [exact, permitted, channelOff, held] = await Promise.all([
		hasExactTiming(),
		hasPermission(),
		isChannelOff(),
		getPending(),
	]);
	// The followed launches are read after the waits above, so a bell pressed meanwhile counts.
	const { cancel, schedule } = planChanges(state.followed, held, { now: Date.now(), exact, rearm: !armed });
	let complete = true;
	for (const identifier of cancel) complete = (await attempt(() => cancelAlert(identifier))) && complete;
	// Only once there is something to put in it, so people who never press a bell get no channel.
	if (schedule.length) await ensureChannel();
	for (const alert of schedule) complete = (await attempt(() => scheduleAlert(alert))) && complete;
	armed ||= complete;

	update({ exact, permitted, channelOff, alerts: summarize(await getPending(), state.followed) });
}

/**
 * Makes the scheduled notifications match the followed launches. Runs are queued, so two can't interleave.
 * Resolves to false if this one failed.
 */
export function syncReminders(): Promise<boolean> {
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

/** Resolves to false if the change applies now but couldn't be saved. */
async function setFollowed(id: number, entry?: Followed): Promise<boolean> {
	await loadReminders();
	const followed = state.followed.filter((other) => other.id !== id);
	const alerts = { ...state.alerts };
	delete alerts[id];
	update({ followed: entry ? [...followed, entry] : followed, alerts });
	const saved = attempt(save);
	void syncReminders();
	return saved;
}

export const followLaunch = (launch: Launch, seenAt: number) => setFollowed(launch.id, follow(launch, seenAt));

export const unfollowLaunch = (id: number) => setFollowed(id);

/** Syncs after each successful load of the launch feed. */
export function watchLaunchFeed(): () => void {
	let synced: number | undefined;
	function check() {
		const { loadedAt, failed } = launchesFeed.getState();
		if (!loadedAt || failed || loadedAt === synced) return;
		synced = loadedAt;
		void syncReminders();
	}
	const unsubscribe = launchesFeed.subscribe(check);
	check();
	return unsubscribe;
}

/** For tests: forgets everything held in memory, as restarting the app would. */
export function restartReminders() {
	state = initialState;
	loading = undefined;
	queue = Promise.resolve();
	armed = false;
}
