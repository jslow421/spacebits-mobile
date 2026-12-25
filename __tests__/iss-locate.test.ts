import * as Location from "expo-location";

import { findDevicePlace } from "@/iss/locate";

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const position = jest.mocked(Location.getCurrentPositionAsync);

beforeEach(() => {
	jest.clearAllMocks();
	jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => jest.useRealTimers());

it("asks for a rough position and rounds it", async () => {
	expect(await findDevicePlace()).toEqual({ latitude: 41.878, longitude: -87.63 });
	expect(position).toHaveBeenCalledWith({ accuracy: Location.Accuracy.Low });
});

it.each([
	[true, false],
	[false, true],
])("reports a refusal (can ask again: %s)", async (canAskAgain, blocked) => {
	permission.mockResolvedValueOnce({ status: "denied", canAskAgain } as never);

	await expect(findDevicePlace()).rejects.toMatchObject({ code: 1, blocked });
	expect(position).not.toHaveBeenCalled();
});

it("gives up on a position that doesn't come", async () => {
	jest.useFakeTimers();
	position.mockImplementationOnce(() => new Promise(() => {}));
	const result = expect(findDevicePlace()).rejects.toMatchObject({ code: 3 });

	await jest.advanceTimersByTimeAsync(20_000);

	await result;
});

it("reports a device that can't say where it is", async () => {
	position.mockRejectedValueOnce(new Error("Location services are disabled"));

	await expect(findDevicePlace()).rejects.toMatchObject({ code: 2 });
});
