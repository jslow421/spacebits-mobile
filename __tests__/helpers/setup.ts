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
jest.mock("expo-location", () => ({
	Accuracy: { Low: 2 },
	requestForegroundPermissionsAsync: jest.fn(async () => ({ status: "granted", canAskAgain: true })),
	getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 41.87812, longitude: -87.62979 } })),
}));
jest.mock("expo-sensors", () => require("./sensors-mock"));
jest.mock("expo-keep-awake", () => require("./sensors-mock"));
