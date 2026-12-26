import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { isFromTheFuture, isPingAlert, pingIdentifier, planPingChanges, type Ping } from "@/lib/voyager";
import {
	attempt,
	cancelAlert,
	ensureChannel,
	getPending,
	hasExactTiming,
	hasPermission,
	isChannelOff,
	remindersSupported,
	scheduleAt,
	voyagerChannel,
} from "@/reminders/notifications";

const storageKey = "spacebits.voyager-ping";

export interface PingState {
	isLoaded: boolean;
	/** Storage couldn't be read, which is not the same as no ping having been sent. */
	unreadable: boolean;
	/** The last ping sent, in flight or arrived. */
	ping?: Ping;
	/** The latest write failed, so the ping may not outlast the app. */
	unsaved: boolean;
	/** Whether the system is holding the ping's alert. Missing until that has been checked. */
	held?: boolean;
	permitted: boolean;
	exact: boolean;
	/** The Android notification channel for the ping has been turned off. */
	channelOff: boolean;
}

const initialState: PingState = {
	isLoaded: false,
	unreadable: false,
	unsaved: false,
	permitted: true,
	exact: true,
	channelOff: false,
};

let state = initialState;
/** The last ping as saved, which `state` leaves out while it is dated ahead of the clock. */
let saved: Ping | undefined;
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();
/** Whether this run of the app has handed the alert to the system again. */
let armed = false;
const listeners = new Set<() => void>();

function update(changes: Partial<PingState>) {
	state = { ...state, ...changes };
	listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export const getPingState = () => state;

export function usePingState(): PingState {
	return useSyncExternalStore(subscribe, getPingState, getPingState);
}

/** Anything that makes no sense is dropped: another ping is quickly sent. */
function parse(stored: string | null): Ping | undefined {
	try {
		const { sentAt, arrivesAt } = (JSON.parse(stored ?? "null") ?? {}) as Partial<Ping>;
		if (Number.isFinite(sentAt) && Number.isFinite(arrivesAt) && arrivesAt! > sentAt!) {
			return { sentAt: sentAt!, arrivesAt: arrivesAt! };
		}
	} catch (error) {
		if (__DEV__) console.warn(error);
	}
	return undefined;
}

/** Hidden rather than forgotten, in case it is the clock that is wrong now. */
const current = () => (saved && !isFromTheFuture(saved, Date.now()) ? saved : undefined);

function checkClock() {
	const ping = current();
	if (ping !== state.ping) update({ ping, held: undefined });
}

/** Reads what was saved, once. A failed read is tried again. */
export function loadPing(): Promise<void> {
	loading ??= AsyncStorage.getItem(storageKey)
		.then((stored) => {
			saved = parse(stored);
			update({ isLoaded: true, unreadable: false, ping: current() });
		})
		.catch((error: unknown) => {
			loading = undefined;
			update({ unreadable: true });
			throw error;
		});
	// Checked every time, as the clock can be changed while the app is open.
	return loading.then(checkClock);
}

async function save() {
	try {
		await AsyncStorage.setItem(storageKey, JSON.stringify(saved));
	} catch (error) {
		update({ unsaved: true });
		throw error;
	}
	update({ unsaved: false });
}

/** Brings the system into line, and reports on `asked`, the ping there was when this run began. */
async function match(asked: Ping | undefined) {
	// Tries again if the write after sending failed.
	if (state.ping) await attempt(save);
	// Nothing about permissions matters before a ping has been sent.
	const [exact, permitted, channelOff] = state.ping
		? await Promise.all([hasExactTiming(), hasPermission(), isChannelOff(voyagerChannel)])
		: [state.exact, state.permitted, state.channelOff];
	const pending = await getPending();
	// The ping is read after the waits above, so one sent meanwhile counts.
	const { cancel, schedule } = planPingChanges(state.ping, pending, { now: Date.now(), exact, rearm: !armed });
	let complete = true;
	for (const identifier of cancel) complete = (await attempt(() => cancelAlert(identifier))) && complete;
	if (schedule) {
		// Only once there is something to put in it, so people who never send a ping get no channel.
		await attempt(() => ensureChannel(voyagerChannel));
		const { identifier, title, body, fireAt, signature } = schedule;
		const notice = { identifier, title, body, fireAt, data: { signature } };
		complete = (await attempt(() => scheduleAt(notice, voyagerChannel))) && complete;
	}
	armed ||= complete;

	const wanted = state.ping && pingIdentifier(state.ping);
	const held = (await getPending()).some(({ identifier }) => isPingAlert(identifier) && identifier === wanted);
	// A ping sent while this run was waiting is for the next run to report on.
	update(state.ping === asked ? { exact, permitted, channelOff, held } : { exact, permitted, channelOff });
}

async function reconcile() {
	await loadPing();
	const asked = state.ping;
	try {
		await match(asked);
	} catch (error) {
		// So that the screen offers a retry, not a wait that never ends.
		if (state.ping === asked && state.held === undefined) update({ held: false });
		throw error;
	}
}

/**
 * Makes the scheduled notification match the saved ping. Runs are queued, so two can't interleave.
 * Resolves to false if this one failed.
 */
export function syncPing(): Promise<boolean> {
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

/**
 * Starts a ping that takes `seconds` to arrive, unless one is still on its way.
 * Resolves to false if it applies now but couldn't be saved.
 */
export async function startPing(seconds: number): Promise<boolean> {
	await loadPing();
	const sentAt = Date.now();
	if (state.ping && state.ping.arrivesAt > sentAt) return true;
	saved = { sentAt, arrivesAt: sentAt + Math.round(seconds * 1000) };
	update({ ping: saved, held: undefined });
	const written = attempt(save);
	void syncPing();
	return written;
}

/** For tests: forgets everything held in memory, as restarting the app would. */
export function restartPing() {
	state = initialState;
	saved = undefined;
	loading = undefined;
	queue = Promise.resolve();
	armed = false;
}
