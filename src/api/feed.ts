import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { API_KEY, API_URL } from "@/config";

const timeoutMs = 15_000;
const defaultStaleAfterMs = 5 * 60_000;
const staleCheckMs = 60_000;
/** How long to leave a feed that answers 503, unless it asks for longer. */
const unavailableDelayMs = 60_000;

export interface FeedState<T> {
	data?: T;
	loadedAt?: number;
	isLoading: boolean;
	/** The latest request failed. `data` still holds the last good response, if there was one. */
	failed: boolean;
	/** Whether the failed request got no answer at all, or a bad one. Only for feeds that ask for details. */
	problem?: "offline" | "unavailable";
	/** After a 503, when the feed may be asked again. Only for feeds that ask for details. */
	retryAt?: number;
	/** When the latest request failed. Only for feeds that ask for details. */
	failedAt?: number;
}

export interface Feed<T> {
	getState: () => FeedState<T>;
	subscribe: (listener: () => void) => () => void;
	refresh: () => Promise<void>;
	refreshIfStale: () => void;
}

/** One shared copy of a response, so a list and its detail screen never disagree or fetch twice. */
export function createFeed<T>(
	path: string,
	isValid: (data: T) => boolean,
	{ needsApiKey = false, staleAfterMs = defaultStaleAfterMs, detailFailures = false } = {},
): Feed<T> {
	let state: FeedState<T> = { isLoading: false, failed: false };
	let request: Promise<void> | undefined;
	const listeners = new Set<() => void>();

	function update(next: FeedState<T>) {
		state = next;
		listeners.forEach((listener) => listener());
	}

	async function load() {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		update({ ...state, isLoading: true });
		let answered = false;
		let retryAt: number | undefined;
		try {
			const response = await fetch(`${API_URL}${path}`, {
				headers: needsApiKey ? { "x-api-key": API_KEY } : undefined,
				signal: controller.signal,
			});
			answered = true;
			if (response.status === 503 && detailFailures) retryAt = Date.now() + retryDelay(response);
			if (!response.ok) throw new Error(`${path} returned ${response.status}`);
			const data = (await response.json()) as T;
			if (!isValid(data)) throw new Error(`${path} returned an unexpected response`);
			update({ data, loadedAt: Date.now(), isLoading: false, failed: false });
		} catch (error) {
			if (__DEV__) console.warn(error);
			const problem = detailFailures ? (answered ? "unavailable" : "offline") : undefined;
			const failedAt = detailFailures ? Date.now() : undefined;
			const { data, loadedAt } = state;
			update({ data, loadedAt, isLoading: false, failed: true, problem, retryAt, failedAt });
		} finally {
			clearTimeout(timer);
		}
	}

	function refresh() {
		// Until the delay is up there is nothing to ask. The state still says that the last request failed.
		if (state.retryAt !== undefined && Date.now() < state.retryAt) return request ?? Promise.resolve();
		request ??= load().finally(() => {
			request = undefined;
		});
		return request;
	}

	return {
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		refresh,
		refreshIfStale() {
			if (!state.loadedAt || Date.now() - state.loadedAt > staleAfterMs) void refresh();
		},
	};
}

function retryDelay(response: Response): number {
	const seconds = Number(response.headers?.get("Retry-After"));
	return Number.isFinite(seconds) ? Math.max(seconds * 1000, unavailableDelayMs) : unavailableDelayMs;
}

/** Passing `enabled: false` follows the feed without loading it. */
export function useFeed<T>(feed: Feed<T>, { enabled = true } = {}): FeedState<T> {
	const state = useSyncExternalStore(feed.subscribe, feed.getState, feed.getState);

	// Only the screen in front loads anything. The tabs behind it stay mounted, and one of their feeds is large.
	useFocusEffect(
		useCallback(() => {
			if (!enabled) return;
			feed.refreshIfStale();
			const timer = setInterval(() => feed.refreshIfStale(), staleCheckMs);
			const subscription = AppState.addEventListener("change", (status) => {
				if (status === "active") feed.refreshIfStale();
			});
			return () => {
				clearInterval(timer);
				subscription.remove();
			};
		}, [feed, enabled]),
	);

	return state;
}
