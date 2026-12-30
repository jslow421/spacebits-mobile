import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { launchesFeed, legacyLaunchesFeed } from "@/api/feeds";
import type { Launch } from "@/api/models";
import { isLaunchId, isScheduleOutdated } from "@/lib/launches";
import { isLegacyOutdated } from "@/lib/legacy-launches";
import {
	follow,
	legacyListing,
	listing,
	noteBadAnswer,
	offsetOf,
	planChanges,
	pruneFollowed,
	updateFollowed,
	type Followed,
	type OffsetKey,
	type ReminderId,
} from "@/lib/reminders";

import {
	attempt,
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

/**
 * Follows are saved in two lists. The old one holds numeric IDs, in the form that earlier versions read, so
 * that rolling the app back finds what it left. Those versions never touch the new one.
 */
export const storageKeys = {
	current: "spacebits.launch-reminders.v2",
	legacy: "spacebits.launch-reminders",
};
/** Where a saved list that couldn't be read is kept, once it has to be replaced. */
const unreadableKey = (key: string) => `${key}.unreadable`;
/** A response older than this may be left over from before the app was put away. */
const recentFor = 10 * 60_000;

export interface SetAlert {
	offset: OffsetKey;
	fireAt: number;
}

export interface ReminderState {
	isLoaded: boolean;
	/** A saved list can't be read, so nothing is loaded. */
	isUnreadable: boolean;
	/** Followed launches on the schedule. */
	followed: Followed<string>[];
	/** Follows saved from the old schedule by an earlier version, until they're replaced or turned off. */
	legacy: Followed<number>[];
	/** Alerts the system is holding, by launch ID. A launch is missing until they have been checked. */
	alerts: Partial<Record<string, SetAlert[]>>;
	permitted: boolean;
	exact: boolean;
	/** The Android notification channel for reminders has been turned off. */
	channelOff: boolean;
}

const initialState: ReminderState = {
	isLoaded: false,
	isUnreadable: false,
	followed: [],
	legacy: [],
	alerts: {},
	permitted: true,
	exact: true,
	channelOff: false,
};

let state = initialState;
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();
let saving: Promise<unknown> = Promise.resolve();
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

/** A saved list is there but makes no sense, which is not the same as nothing being followed. */
export class UnreadableReminders extends Error {
	constructor(readonly broken: { key: string; stored: string }[]) {
		super("The saved reminders can’t be read");
	}
}

type IsId<Id> = (value: unknown) => value is Id;
const isLegacyId: IsId<number> = (value): value is number => typeof value === "number";

function isEntry<Id extends ReminderId>(value: unknown, isId: IsId<Id>): value is Followed<Id> {
	const { id, title, anchor, seenAt } = (value ?? {}) as Partial<Followed>;
	return (
		isId(id) &&
		typeof title === "string" &&
		typeof seenAt === "number" &&
		(anchor === undefined || typeof anchor?.time === "number")
	);
}

/** Returns undefined if the list is damaged. */
function parse<Id extends ReminderId>(stored: string | null, isId: IsId<Id>): Followed<Id>[] | undefined {
	if (stored === null) return [];
	try {
		const value: unknown = JSON.parse(stored);
		return Array.isArray(value) && value.every((entry) => isEntry(entry, isId)) ? value : undefined;
	} catch {
		return undefined;
	}
}

const read = () => Promise.all([AsyncStorage.getItem(storageKeys.current), AsyncStorage.getItem(storageKeys.legacy)]);

/** Leaves out old reminders that a newer one has taken the place of, should removing them not have been saved. */
function withoutReplaced(legacy: Followed<number>[], followed: Followed<string>[]): Followed<number>[] {
	const replaced = new Set(followed.map(({ replaces }) => replaces));
	return legacy.filter(({ id }) => !replaced.has(id));
}

/** Reads what was saved, once. A failed read is tried again, so it can't be taken for "nothing followed". */
export function loadReminders(): Promise<void> {
	loading ??= read()
		.then(([current, legacy]) => {
			const followed = parse(current, isLaunchId);
			const old = parse(legacy, isLegacyId);
			if (!followed || !old) {
				const broken = [
					...(followed ? [] : [{ key: storageKeys.current, stored: current! }]),
					...(old ? [] : [{ key: storageKeys.legacy, stored: legacy! }]),
				];
				update({ isUnreadable: true });
				throw new UnreadableReminders(broken);
			}
			update({ isLoaded: true, isUnreadable: false, followed, legacy: withoutReplaced(old, followed) });
		})
		.catch((error: unknown) => {
			loading = undefined;
			throw error;
		});
	return loading;
}

/**
 * The new list is written first, as it records what it replaces. If the old list can't then be written, the
 * record stays, and loading finishes the job.
 */
async function write() {
	// Taken together. A bell pressed between the writes has its own write queued, and mixing the two could leave a
	// reminder in neither list.
	const { followed, legacy } = state;
	await AsyncStorage.setItem(storageKeys.current, JSON.stringify(followed));
	await AsyncStorage.setItem(storageKeys.legacy, JSON.stringify(legacy));
	const replaced = new Set(followed.flatMap(({ replaces }) => (replaces === undefined ? [] : [replaces])));
	if (!replaced.size) return;
	// Only the records of what has now been removed are done with.
	const settle = (entries: Followed<string>[]) =>
		entries.map((entry) => (replaced.has(entry.replaces!) ? { ...entry, replaces: undefined } : entry));
	update({ followed: settle(state.followed) });
	await AsyncStorage.setItem(storageKeys.current, JSON.stringify(settle(followed)));
}

/** One write at a time, so that two can't interleave. */
function save(): Promise<void> {
	const result = saving.then(write);
	saving = result.catch(() => {});
	return result;
}

/**
 * Replaces saved lists that can't be read, when the person presses a bell. The old values are kept, and
 * launches that still have alerts scheduled stay followed.
 */
export async function recoverReminders({ broken }: UnreadableReminders) {
	for (const { key, stored } of broken) await AsyncStorage.setItem(unreadableKey(key), stored);
	const [held, [current, legacy]] = await Promise.all([getPending(), read()]);
	// Another press may have got here first.
	if (state.isLoaded) return;

	function rebuild<Id extends ReminderId>(isId: IsId<Id>): Followed<Id>[] {
		const found = new Map<Id, Followed<Id>>();
		for (const { identifier, launchId, title = "Launch", anchor } of held) {
			if (offsetOf(identifier) && isId(launchId) && anchor) {
				found.set(launchId, { id: launchId, title, anchor, seenAt: Date.now() });
			}
		}
		return [...found.values()];
	}
	const followed = parse(current, isLaunchId) ?? rebuild(isLaunchId);
	const old = parse(legacy, isLegacyId) ?? rebuild(isLegacyId);
	loading = Promise.resolve();
	update({ isLoaded: true, isUnreadable: false, followed, legacy: withoutReplaced(old, followed) });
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

/**
 * Only a response that has just arrived may move, cancel or forget anything. At start up and on resume a sync
 * runs before the refresh, when what is in memory, if anything, can be days old.
 */
const justArrived = (loadedAt: number | undefined, failed: boolean, now: number): loadedAt is number =>
	loadedAt !== undefined && !failed && now - loadedAt < recentFor;

function followSchedule(now: number) {
	const { data, loadedAt, failed } = launchesFeed.getState();
	// A response can also arrive just now with a schedule that the backend hasn't managed to collect for a while.
	if (!data || !justArrived(loadedAt, failed, now) || isScheduleOutdated(data.updated_at, now)) return;
	const followed = updateFollowed(state.followed, listing(data.launches, loadedAt), loadedAt);
	update({ followed: pruneFollowed(followed, now) });
}

function followLegacySchedule(now: number) {
	const { data, loadedAt, failed, problem, failedAt } = legacyLaunchesFeed.getState();
	const isNew = data !== undefined && justArrived(loadedAt, failed, now);
	if (isNew && !isLegacyOutdated(data.collected_at, now)) {
		const resumed = state.legacy.map((entry) => ({ ...entry, paused: undefined, failingSince: undefined }));
		const legacy = updateFollowed(resumed, legacyListing(data.launches.result, loadedAt), loadedAt);
		update({ legacy: pruneFollowed(legacy, now) });
		return;
	}
	// Being offline says nothing about the old schedule. An answer that is no use does, but only while it's news:
	// a failure remembered from before the app was put away waits for the schedule to be asked again.
	let seenAt: number | undefined;
	if (isNew) seenAt = loadedAt;
	else if (problem === "unavailable" && justArrived(failedAt, false, now)) seenAt = failedAt;
	if (seenAt !== undefined) update({ legacy: noteBadAnswer(state.legacy, seenAt) });
}

async function reconcile() {
	await loadReminders();
	const now = Date.now();
	followSchedule(now);
	followLegacySchedule(now);
	// The alerts have to match what's on screen even when that can't be saved.
	await attempt(save);

	const [exact, permitted, channelOff, held] = await Promise.all([
		hasExactTiming(),
		hasPermission(),
		isChannelOff(),
		getPending(),
	]);
	// The followed launches are read after the waits above, so a bell pressed meanwhile counts.
	const everything = () => [...state.followed, ...state.legacy];
	const { cancel, schedule } = planChanges(everything(), held, { now: Date.now(), exact, rearm: !armed });
	let complete = true;
	for (const identifier of cancel) complete = (await attempt(() => cancelAlert(identifier))) && complete;
	// Only once there is something to put in it, so people who never press a bell get no channel.
	if (schedule.length) await ensureChannel();
	for (const alert of schedule) complete = (await attempt(() => scheduleAlert(alert))) && complete;
	armed ||= complete;

	update({ exact, permitted, channelOff, alerts: summarize(await getPending(), everything()) });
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

/** Applies a change to the follows. Resolves to false if it applies now but couldn't be saved. */
async function change(ids: ReminderId[], apply: () => Partial<ReminderState>): Promise<boolean> {
	await loadReminders();
	const alerts = { ...state.alerts };
	for (const id of ids) delete alerts[id];
	update({ ...apply(), alerts });
	const saved = attempt(save);
	void syncReminders();
	return saved;
}

/** A follow of a launch from the schedule. From an out of date one, it holds no time until a newer one arrives. */
function newEntry(launch: Launch, seenAt: number, isOutdated: boolean): Followed<string> {
	const entry = follow(launch, seenAt);
	return isOutdated ? { ...entry, anchor: undefined } : entry;
}

const without = <Id extends ReminderId>(followed: Followed<Id>[], id: ReminderId) =>
	followed.filter((entry) => entry.id !== id);

export const followLaunch = (launch: Launch, seenAt: number, { isOutdated = false } = {}) =>
	change([launch.id], () => ({
		followed: [...without(state.followed, launch.id), newEntry(launch, seenAt, isOutdated)],
	}));

export const unfollowLaunch = (id: ReminderId) =>
	change([id], () => ({ followed: without(state.followed, id), legacy: without(state.legacy, id) }));

/** Follows a launch in place of one saved from the old schedule, which the person has said is the same. */
export const replaceReminder = (legacyId: number, launch: Launch, seenAt: number, { isOutdated = false } = {}) =>
	change([legacyId, launch.id], () => {
		// A follow that's already there keeps its time, which an out of date schedule couldn't give it back.
		const current = state.followed.find((other) => other.id === launch.id);
		const entry = { ...(current ?? newEntry(launch, seenAt, isOutdated)), replaces: legacyId };
		return {
			followed: [...without(state.followed, launch.id), entry],
			legacy: without(state.legacy, legacyId),
		};
	});

/** Syncs after each successful load of the schedule, and after every answer about the old one. */
export function watchLaunchFeed(): () => void {
	let synced: number | undefined;
	function check() {
		const { loadedAt, failed } = launchesFeed.getState();
		if (!loadedAt || failed || loadedAt === synced) return;
		synced = loadedAt;
		void syncReminders();
	}
	let wasLoading = legacyLaunchesFeed.getState().isLoading;
	function checkLegacy() {
		const { isLoading } = legacyLaunchesFeed.getState();
		if (wasLoading && !isLoading) void syncReminders();
		wasLoading = isLoading;
	}
	const unsubscribe = [launchesFeed.subscribe(check), legacyLaunchesFeed.subscribe(checkLegacy)];
	check();
	return () => unsubscribe.forEach((stop) => stop());
}

/** For tests: forgets everything held in memory, as restarting the app would. */
export function restartReminders() {
	state = initialState;
	loading = undefined;
	queue = Promise.resolve();
	saving = Promise.resolve();
	armed = false;
}
