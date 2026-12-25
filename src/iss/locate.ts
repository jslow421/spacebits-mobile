import * as Location from "expo-location";
import { Platform } from "react-native";

import type { Coordinates } from "@/lib/iss/location";

const timeoutMs = 20_000;

/** Carries the browser's geolocation codes, which `locationError` puts into words. */
export class LocateError extends Error {
	constructor(
		readonly code: 1 | 2 | 3,
		/** The system won't ask again, so only its settings can change the answer. */
		readonly blocked = false,
	) {
		super("The device location isn’t available");
	}
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new LocateError(3)), timeoutMs);
		promise.then(resolve, reject).finally(() => clearTimeout(timer));
	});
}

/** A rough position is plenty: the station is visible from hundreds of kilometres around. */
export async function findDevicePlace(): Promise<Coordinates> {
	try {
		// A browser asks as part of finding the position, and asking separately there can wait for ever.
		if (Platform.OS !== "web") {
			const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
			if (status !== "granted") throw new LocateError(1, !canAskAgain);
		}
		const { coords } = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }));
		// About 100 metres, which is more than the calculation needs.
		const round = (value: number) => Math.round(value * 1000) / 1000;
		return { latitude: round(coords.latitude), longitude: round(coords.longitude) };
	} catch (error) {
		if (error instanceof LocateError) throw error;
		if (__DEV__) console.warn(error);
		throw new LocateError((error as { code?: unknown })?.code === 1 ? 1 : 2);
	}
}
