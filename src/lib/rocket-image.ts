import type { ImageSource } from "expo-image";

const images: Record<string, ImageSource | number> = {
	Alpha: require("@/assets/rockets/alpha.png"),
	"Firefly Alpha": require("@/assets/rockets/alpha.png"),
	"Ariane 5": require("@/assets/rockets/ariane5.jpg"),
	"Ceres-1": require("@/assets/rockets/ceres-1.jpg"),
	"Delta IV Heavy": require("@/assets/rockets/delta4heavy.jpg"),
	Electron: require("@/assets/rockets/electron.jpg"),
	"Falcon 9": require("@/assets/rockets/falcon9.jpg"),
	"Falcon Heavy": require("@/assets/rockets/falcon-heavy.jpg"),
	"Kinetica-1": require("@/assets/rockets/kinetica1.jpg"),
	"Kinetica 1": require("@/assets/rockets/kinetica1.jpg"),
	"Long March 4C": require("@/assets/rockets/longmarch4c.jpg"),
	"Long March 7A": require("@/assets/rockets/longmarch7.jpg"),
	"Miura 1": require("@/assets/rockets/miura1.jpg"),
	"New Shepard": require("@/assets/rockets/new_shepard.jpg"),
	"Soyuz-2": require("@/assets/rockets/soyuz2.jpg"),
	"Soyuz 2": require("@/assets/rockets/soyuz2.jpg"),
	SpaceShipTwo: require("@/assets/rockets/spaceshiptwo.jpg"),
};
const fallback = require("@/assets/rockets/launch.webp");

/** The schedule names variants too, such as "Falcon 9 Block 5", which look like the rocket they're named for. */
export function rocketImage(vehicle: string | null | undefined): ImageSource | number {
	const name = Object.keys(images).find((key) => new RegExp(`^${key}(?![a-z0-9])`, "i").test(vehicle ?? ""));
	return name ? images[name] : fallback;
}
