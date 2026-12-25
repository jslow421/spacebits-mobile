import { alertLimit, passAlert, planPassChanges, upcomingAlerts } from "@/lib/iss/alerts";
import type { VisiblePass } from "@/lib/iss/passes";

const minute = 60_000;
const now = Date.parse("2099-01-01T00:00Z");

function makePass(startsIn: number, to = 135): VisiblePass {
	const time = now + startsIn;
	return {
		start: { time, azimuth: 315, elevation: 10 },
		peak: { time: time + 3 * minute, azimuth: 225, elevation: 66.6 },
		end: { time: time + 5 * minute + 12_000, azimuth: to, elevation: 12 },
		limitedByCoverage: false,
	};
}

/** What the system would be holding after scheduling these. */
const held = (passes: VisiblePass[], exact = true) => passes.map((pass) => passAlert(pass, exact));

describe("an alert", () => {
	it("fires 10 minutes before and says when and where to look", () => {
		const alert = passAlert(makePass(60 * minute), true);

		expect(alert.fireAt).toBe(now + 50 * minute);
		expect(alert.title).toBe("ISS pass in 10 minutes");
		expect(alert.body).toMatch(
			/Jan 1.*: look NW first, then it moves to the SE\. Peaks 67° up, visible for 5 min 12 sec\.$/,
		);
	});

	it("doesn't say how long is left when it may be late", () => {
		const { title, body } = passAlert(makePass(60 * minute), false);

		expect(`${title} ${body}`).not.toMatch(/10 minutes/);
		expect(body).toMatch(/Jan 1.*look NW/);
	});

	it("says when a pass doesn't leave the direction it appears in", () => {
		expect(passAlert(makePass(60 * minute, 310), true).body).toContain("and it stays in the NW.");
	});
});

describe("planning", () => {
	const passes = Array.from({ length: 25 }, (_, index) => makePass((index + 1) * 95 * minute));

	it("sets only the next 20", () => {
		const { cancel, schedule } = planPassChanges(passes, [], { now, exact: true });

		expect(cancel).toEqual([]);
		expect(schedule).toHaveLength(alertLimit);
		expect(schedule.map(({ fireAt }) => fireAt)).toEqual(
			passes.slice(0, 20).map(({ start }) => start.time - 10 * minute),
		);
	});

	it("leaves out passes too close to be warned of, and counts 20 from there", () => {
		const soon = makePass(9 * minute);

		expect(upcomingAlerts([soon, ...passes], now, true)[0].fireAt).toBe(passes[0].start.time - 10 * minute);
		expect(upcomingAlerts([soon, ...passes], now, true)).toHaveLength(20);
	});

	it("does nothing when the system already holds what's wanted, unless re-arming", () => {
		const pending = held(passes.slice(0, 20));

		expect(planPassChanges(passes, pending, { now, exact: true })).toEqual({ cancel: [], schedule: [] });
		const rearmed = planPassChanges(passes, pending, { now, exact: true, rearm: true });
		expect(rearmed.cancel).toEqual([]);
		expect(rearmed.schedule).toHaveLength(20);
	});

	it("cancels what's stale and schedules what changed", () => {
		const old = makePass(30 * 24 * 60 * minute);
		const pending = [...held([old]), ...held(passes.slice(0, 20), false)];

		const { cancel, schedule } = planPassChanges(passes, pending, { now, exact: true });

		expect(cancel).toHaveLength(21);
		expect(schedule).toHaveLength(20);
	});

	it("cancels everything when there are no passes to tell of, but leaves other notifications alone", () => {
		const reminder = { identifier: "launch-reminder:1:1h", fireAt: now + minute };

		const { cancel } = planPassChanges([], [reminder, ...held(passes.slice(0, 2))], { now, exact: true });

		expect(cancel).toEqual(held(passes.slice(0, 2)).map(({ identifier }) => identifier));
	});

	it("keeps a late alarm that is still waiting while its pass stands, even if the pass has shifted", () => {
		const waiting = held([makePass(9 * minute)], false);

		expect(planPassChanges([makePass(9 * minute)], waiting, { now, exact: false }).cancel).toEqual([]);
		expect(planPassChanges([makePass(9 * minute + 20_000)], waiting, { now, exact: false }).cancel).toEqual([]);
		// Gone altogether, or moved far enough to get an alert of its own.
		expect(planPassChanges([makePass(95 * minute)], waiting, { now, exact: false }).cancel).toHaveLength(1);
		expect(planPassChanges([makePass(13 * minute)], waiting, { now, exact: false }).cancel).toHaveLength(1);
	});

	it("keeps the alarm of a pass that a newer trajectory brings too close to set again", () => {
		// Due to fire in a minute.
		const set = held([makePass(11 * minute)]);

		for (const startsIn of [9.5 * minute, 10 * minute + 3000]) {
			const moved = [makePass(startsIn)];
			expect(planPassChanges(moved, set, { now, exact: true })).toEqual({ cancel: [], schedule: [] });
			expect(planPassChanges(moved, set, { now, exact: true, rearm: true })).toEqual({
				cancel: [],
				schedule: [],
			});
		}
	});

	it("replaces it while there is still time to set the new one", () => {
		const set = held([makePass(11 * minute)]);

		const { cancel, schedule } = planPassChanges([makePass(10.5 * minute)], set, { now, exact: true });

		expect(cancel).toHaveLength(1);
		expect(schedule).toHaveLength(1);
	});

	it("keeps only one alarm for a pass", () => {
		const two = held([makePass(11 * minute), makePass(12 * minute)]);

		expect(planPassChanges([makePass(9 * minute)], two, { now, exact: true }).cancel).toHaveLength(1);
	});

	it("keeps no alarm for passes that are gone, as after the place is removed", () => {
		const set = held([makePass(11 * minute)]);

		expect(planPassChanges([], set, { now, exact: true }).cancel).toHaveLength(1);
		expect(planPassChanges([makePass(120 * minute)], set, { now, exact: true }).cancel).toHaveLength(1);
	});
});
