import { Accelerometer, Magnetometer } from "expo-sensors";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

import type { Look } from "@/lib/iss/orbit";
import { downVector, pointingOf, smooth, type Vector3 } from "@/lib/iss/pointing";

const updateEvery = 100;

export type Orientation =
	/** No reading yet. */
	| { status: "starting" }
	| { status: "unavailable"; reason: string }
	/** `look` is where the top edge points, from magnetic north, and `strength` the field in microteslas. */
	| { status: "reading"; look: Look; strength: number };

const starting: Orientation = { status: "starting" };

const unavailable = (why: string): Orientation => ({
	status: "unavailable",
	reason: `${why} Use the directions below.`,
});

const missing = () =>
	unavailable(
		Platform.OS === "web"
			? "A browser can’t use your phone’s compass, so there’s no arrow here."
			: "This device doesn’t have the compass and motion sensors an arrow needs.",
	);

/** Follows the accelerometer and magnetometer while `isOn`. Neither needs a permission. */
export function useOrientation(isOn: boolean): Orientation {
	const [orientation, setOrientation] = useState<Orientation>(starting);

	useEffect(() => {
		if (!isOn) return;
		let stopped = false;
		const subscriptions: { remove: () => void }[] = [];
		let down: Vector3 | undefined;
		let field: Vector3 | undefined;
		// Smoothed on its own: the smoothed field shrinks while the phone is waved about, though the field doesn't.
		let strength: [number] | undefined;
		let downAt = 0;
		let fieldAt = 0;

		function publish() {
			const look = down && field && pointingOf(down, field);
			setOrientation(look ? { status: "reading", look, strength: strength![0] } : starting);
		}

		function remove() {
			for (const subscription of subscriptions.splice(0)) {
				try {
					subscription.remove();
				} catch (error) {
					if (__DEV__) console.warn(error);
				}
			}
		}

		async function start() {
			try {
				// One after the other: a browser has no magnetometer, and is slow to say about its accelerometer.
				const isAvailable = (await Magnetometer.isAvailableAsync()) && (await Accelerometer.isAvailableAsync());
				if (stopped) return;
				if (!isAvailable) return setOrientation(missing());
				Magnetometer.setUpdateInterval(updateEvery);
				Accelerometer.setUpdateInterval(updateEvery);
				subscriptions.push(
					Magnetometer.addListener(({ x, y, z, timestamp }) => {
						const magnitude = Math.hypot(x, y, z);
						// Nothing at all, as before the compass is calibrated, is no reading.
						if (magnitude < 1) return;
						field = smooth(field, [x, y, z], timestamp - fieldAt);
						strength = smooth(strength, [magnitude], timestamp - fieldAt);
						fieldAt = timestamp;
					}),
				);
				subscriptions.push(
					Accelerometer.addListener((reading) => {
						down = smooth(down, downVector(reading, Platform.OS), reading.timestamp - downAt);
						downAt = reading.timestamp;
						publish();
					}),
				);
			} catch (error) {
				if (__DEV__) console.warn(error);
				remove();
				if (!stopped) setOrientation(unavailable("Couldn’t read this device’s sensors, so there’s no arrow."));
			}
		}

		void start();
		return () => {
			stopped = true;
			remove();
			// An old reading would be wrong by the time this starts again.
			setOrientation((previous) => (previous.status === "reading" ? starting : previous));
		};
	}, [isOn]);

	return orientation;
}
