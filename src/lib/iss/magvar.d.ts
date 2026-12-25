// magvar ships without types. It evaluates the World Magnetic Model 2025–2030.
declare module "magvar" {
	/** How far magnetic north is from true north, in degrees, east positive. `altitude` is in kilometres. */
	export function magvar(latitude: number, longitude: number, altitude?: number, when?: number | Date): number;
}
