// Stands in for expo-task-manager and expo-background-task, which between them hold what is registered.
export const registered = new Map<string, object>();

export const taskManager = {
	defineTask: jest.fn(),
	isTaskRegisteredAsync: jest.fn(async (name: string) => registered.has(name)),
	getTaskOptionsAsync: jest.fn(async (name: string) => registered.get(name) ?? null),
};

export const backgroundTask = {
	BackgroundTaskResult: { Success: 1, Failed: 2 },
	// As the library does, this leaves a task that's already registered as it is.
	registerTaskAsync: jest.fn(async (name: string, options: object) => {
		if (!registered.has(name)) registered.set(name, options);
	}),
	unregisterTaskAsync: jest.fn(async (name: string) => {
		registered.delete(name);
	}),
};
