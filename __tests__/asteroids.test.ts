import { closestObject, describeObject, diameter, missDistance } from "@/lib/asteroids";

const approach = (orbiting_body: string, miles: string) => ({ orbiting_body, miss_distance: { miles } });

describe("missDistance", () => {
	it("takes the closest pass by Earth and ignores other bodies and bad values", () => {
		const object = {
			close_approach_data: [
				approach("Venus", "10"),
				approach("Earth", "900.5"),
				approach("Earth", "500.25"),
				approach("Earth", "unknown"),
				approach("Earth", "-1"),
			],
		};
		expect(missDistance(object)).toBe(500.25);
	});

	it("is Infinity without a pass by Earth", () => {
		expect(missDistance({})).toBe(Infinity);
		expect(missDistance({ close_approach_data: [approach("Mars", "10")] })).toBe(Infinity);
	});
});

describe("diameter", () => {
	it("uses feet for small objects and miles for large ones", () => {
		const object = { estimated_diameter: { miles: { estimated_diameter_min: 0.1, estimated_diameter_max: 1.25 } } };
		expect(diameter(object)).toBe("528 ft to 1.3 mi");
	});

	it("is undefined when either bound is missing", () => {
		expect(diameter({})).toBeUndefined();
		expect(diameter({ estimated_diameter: { miles: { estimated_diameter_min: 1 } } })).toBeUndefined();
	});
});

describe("closestObject", () => {
	const passing = (name: string, miles: string) => ({ name, close_approach_data: [approach("Earth", miles)] });

	it("picks the nearest pass by Earth", () => {
		const near = passing("Near", "900000");

		expect(closestObject([{ name: "Unknown" }, passing("Far", "5000000"), near])).toBe(near);
		expect(describeObject(near)).toBe("Misses Earth by 900,000 mi");
	});

	it("picks none when no miss distance is given", () => {
		expect(closestObject([])).toBeUndefined();
		expect(closestObject([{ name: "Unknown" }])).toBeUndefined();
	});
});
