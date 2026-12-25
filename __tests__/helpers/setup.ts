// Native modules that have no implementation under Jest.
jest.mock("expo-notifications", () => require("./notifications-mock"));
jest.mock("@react-native-async-storage/async-storage", () =>
	require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-task-manager", () => ({ defineTask: jest.fn() }));
jest.mock("expo-background-task", () => ({
	BackgroundTaskResult: { Success: 1, Failed: 2 },
	registerTaskAsync: jest.fn(async () => {}),
	unregisterTaskAsync: jest.fn(async () => {}),
}));
