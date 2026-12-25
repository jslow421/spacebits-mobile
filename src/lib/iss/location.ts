export type Coordinates = { latitude: number; longitude: number };

export function parseCoordinates(latitude: string, longitude: string): Coordinates | undefined {
	const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
	if (!decimal.test(latitude.trim()) || !decimal.test(longitude.trim())) return;
	const lat = Number(latitude);
	const lon = Number(longitude);
	if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) return { latitude: lat, longitude: lon };
}

export function locationError(code: number) {
	if (code === 1) return "Location permission was declined. Enter your coordinates to find passes.";
	if (code === 3) return "The location request timed out. Try again or enter your coordinates.";
	return "Your device could not provide a location. Enter your coordinates to find passes.";
}
