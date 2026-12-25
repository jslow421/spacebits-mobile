// Stands in for expo-sensors and expo-keep-awake, with readings that the test sends.
type Reading = { x: number; y: number; z: number };
type Sample = Reading & { timestamp: number };

function sensor() {
	const listeners = new Set<(reading: Sample) => void>();
	return {
		listeners,
		isAvailableAsync: jest.fn(async () => true),
		setUpdateInterval: jest.fn(),
		addListener: jest.fn((listener: (reading: Sample) => void) => {
			listeners.add(listener);
			return { remove: () => void listeners.delete(listener) };
		}),
	};
}

export const Accelerometer = sensor();
export const Magnetometer = sensor();

/** The tags holding the screen awake. */
export const awake = new Set<string>();
export const activateKeepAwakeAsync = jest.fn(async (tag: string) => void awake.add(tag));
export const deactivateKeepAwake = jest.fn(async (tag: string) => void awake.delete(tag));
export const useKeepAwake = jest.fn();

export function resetSensors() {
	for (const { listeners, isAvailableAsync } of [Accelerometer, Magnetometer]) {
		listeners.clear();
		isAvailableAsync.mockImplementation(async () => true);
	}
	awake.clear();
}

export const isListening = () => Accelerometer.listeners.size + Magnetometer.listeners.size > 0;

/**
 * The readings an iPhone would give with its top edge pointing to an azimuth, from magnetic north, and elevation,
 * screen up. Android's accelerometer reports the opposite.
 */
export function readingsFor(azimuth: number, elevation: number, platform = "ios", strength = 50) {
	const radians = Math.PI / 180;
	const [sinA, cosA] = [Math.sin(azimuth * radians), Math.cos(azimuth * radians)];
	const [sinE, cosE] = [Math.sin(elevation * radians), Math.cos(elevation * radians)];
	// The phone's axes, in east, north and up.
	const right = [cosA, -sinA, 0];
	const top = [sinA * cosE, cosA * cosE, sinE];
	const out = [-sinA * sinE, -cosA * sinE, cosE];
	const inPhone = (world: number[]) => {
		const [x, y, z] = [right, top, out].map((axis) => axis.reduce((sum, value, i) => sum + value * world[i], 0));
		return { x, y, z };
	};
	// The field dips 60° below magnetic north.
	const field = inPhone([0, strength * 0.5, -strength * Math.sqrt(0.75)]);
	const down = inPhone([0, 0, -1]);
	const flip = platform === "android" ? -1 : 1;
	return { field, acceleration: { x: down.x * flip, y: down.y * flip, z: down.z * flip } };
}

let seconds = 0;

/** Sends one reading from each sensor, a tenth of a second after the last. */
export function emit({ field, acceleration }: { field: Reading; acceleration: Reading }) {
	seconds += 0.1;
	Magnetometer.listeners.forEach((listener) => listener({ ...field, timestamp: seconds }));
	Accelerometer.listeners.forEach((listener) => listener({ ...acceleration, timestamp: seconds }));
}
