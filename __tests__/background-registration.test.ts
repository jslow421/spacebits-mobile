import * as BackgroundTask from "expo-background-task";

import { backgroundTaskName, setBackgroundRefresh } from "@/reminders/background";

import { registered } from "./helpers/background-mock";

const interval = () => registered.get(backgroundTaskName);

beforeEach(async () => {
	await setBackgroundRefresh(undefined);
	jest.clearAllMocks();
});

it("starts the task over to change how often it runs", async () => {
	await setBackgroundRefresh(60);
	await setBackgroundRefresh(15);

	expect(interval()).toEqual({ minimumInterval: 15 });
	expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalledTimes(1);
});

it("leaves a task alone that already runs that often", async () => {
	await setBackgroundRefresh(15);
	await setBackgroundRefresh(15);

	expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledTimes(1);
	expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
});

it("ends on the last change asked for, however close together they come", async () => {
	const changes = [15, 60, undefined, 60, 15].map(setBackgroundRefresh);
	await Promise.all(changes);

	expect(interval()).toEqual({ minimumInterval: 15 });

	await Promise.all([setBackgroundRefresh(60), setBackgroundRefresh(undefined)]);

	expect(interval()).toBeUndefined();
});
