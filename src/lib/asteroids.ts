import type { NearEarthObject } from "@/api/models";

/** Closest reported pass by Earth in miles, or Infinity if the feed has none. */
export function missDistance(object: NearEarthObject): number {
	let closest = Infinity;
	for (const approach of object.close_approach_data ?? []) {
		if (approach.orbiting_body !== "Earth") continue;
		const miles = Number.parseFloat(approach.miss_distance?.miles ?? "");
		if (Number.isFinite(miles) && miles >= 0) closest = Math.min(closest, miles);
	}
	return closest;
}

function size(miles: number): string {
	return miles < 0.2 ? `${Math.round(miles * 5280)} ft` : `${miles.toFixed(1)} mi`;
}

export function diameter(object: NearEarthObject): string | undefined {
	const { estimated_diameter_min: min, estimated_diameter_max: max } = object.estimated_diameter?.miles ?? {};
	if (typeof min !== "number" || typeof max !== "number") return undefined;
	return `${size(min)} to ${size(max)}`;
}
