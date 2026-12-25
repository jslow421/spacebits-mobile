// Stands in for expo-notifications, holding scheduled notifications in memory as the system would.
import type { NotificationHandler, NotificationRequestInput, NotificationResponse } from "expo-notifications";

export const AndroidImportance = { NONE: 2, HIGH: 6 };
export const IosAuthorizationStatus = { PROVISIONAL: 3 };
export const SchedulableTriggerInputTypes = { DATE: "date" };

const granted = { status: "granted", granted: true, canAskAgain: true };
const undetermined = { status: "undetermined", granted: false, canAskAgain: true };
const denied = { status: "denied", granted: false, canAskAgain: false };

export const system = {
	held: new Map<string, NotificationRequestInput>(),
	permission: undetermined,
	/** What the person picks when prompted. */
	answer: granted,
	exact: true,
	/** The person has turned the Android channel off. */
	channelOff: false,
	lastResponse: null as NotificationResponse | null,
	listeners: new Set<(response: NotificationResponse) => void>(),
	/** Kept through resets, because the app sets it once, when it loads. */
	handler: null as NotificationHandler | null,
	grant() {
		system.permission = granted;
	},
	refuse() {
		system.permission = undetermined;
		system.answer = denied;
	},
	reset() {
		system.held.clear();
		system.listeners.clear();
		system.permission = undetermined;
		system.answer = granted;
		system.exact = true;
		system.channelOff = false;
		system.lastResponse = null;
		jest.clearAllMocks();
	},
};

export const setNotificationHandler = jest.fn((handler: NotificationHandler) => {
	system.handler = handler;
});
export const setNotificationChannelAsync = jest.fn(async () => null);
export const getNotificationChannelAsync = jest.fn(async () => ({
	importance: system.channelOff ? AndroidImportance.NONE : AndroidImportance.HIGH,
}));
export const getPermissionsAsync = jest.fn(async () => system.permission);
export const requestPermissionsAsync = jest.fn(async () => (system.permission = system.answer));
export const getExactAlarmPermissionsAsync = jest.fn(async () => ({ granted: system.exact }));
export const requestExactAlarmPermissionsAsync = jest.fn(async () => ({ granted: (system.exact = true) }));
export const getAllScheduledNotificationsAsync = jest.fn(async () => [...system.held.values()]);
export const scheduleNotificationAsync = jest.fn(async (request: NotificationRequestInput) => {
	system.held.set(request.identifier!, request);
	return request.identifier!;
});
export const cancelScheduledNotificationAsync = jest.fn(async (identifier: string) => {
	system.held.delete(identifier);
});
export const addNotificationResponseReceivedListener = jest.fn((listener: (response: NotificationResponse) => void) => {
	system.listeners.add(listener);
	return { remove: () => system.listeners.delete(listener) };
});
export const getLastNotificationResponse = jest.fn(() => system.lastResponse);
export const clearLastNotificationResponse = jest.fn(() => {
	system.lastResponse = null;
});
