// The parts of the SpaceBits-services responses that the app reads.

/** A Launch Library status or time precision. Go by the ID, as the labels can be empty. */
export interface LaunchCode {
	id: number;
	name?: string | null;
	abbrev?: string | null;
}

/** A launch from `/upcoming-launches`. Anything but the ID, name and `net` can be null. */
export interface Launch {
	/** A Launch Library UUID, shared with `/launch-results`. */
	id: string;
	name: string;
	mission: string | null;
	provider: string | null;
	vehicle: string | null;
	pad: string | null;
	location: string | null;
	orbit: string | null;
	mission_description: string | null;
	status: LaunchCode | null;
	net_precision: LaunchCode | null;
	/** "No earlier than". For ordering and coarse dates only, as much of it can be a placeholder. */
	net: string;
	/** The confirmed liftoff time, and the only thing to count down or set alerts by. */
	liftoff_at: string | null;
	window_start: string | null;
	window_end: string | null;
	/** Launch probability as a percentage. */
	probability: number | null;
	weather_concerns: string | null;
}

export interface LaunchesResponse {
	/** When the backend last collected the schedule. */
	updated_at: string;
	launches: Launch[];
}

/**
 * The parts of a launch from the old `/upcomingLaunches` that reminders saved by earlier versions go by. Its
 * numeric IDs have nothing to do with the ones above.
 */
export interface LegacyLaunch {
	id: number;
	name: string | null;
	provider: { name: string | null } | null;
	t0: string | null;
	win_open: string | null;
	/** Unix time in seconds that orders the schedule. */
	sort_date: string | null;
}

export interface LegacyLaunchesResponse {
	/** When the backend last fetched the old schedule. */
	collected_at?: string;
	launches: { result: LegacyLaunch[] };
}

export interface NearEarthObject {
	id?: string;
	name?: string;
	is_potentially_hazardous_asteroid?: boolean;
	estimated_diameter?: {
		miles?: { estimated_diameter_min?: number; estimated_diameter_max?: number };
	};
	close_approach_data?: { orbiting_body?: string; miss_distance?: { miles?: string } }[];
}

export interface NeoResponse {
	data: { near_earth_objects: NearEarthObject[] };
}

export interface Person {
	name: string;
	craft: string;
	agency?: string;
	nationality?: string;
	/** Career total in whole days, including the current flight, as of the snapshot. */
	days_in_space?: number;
	/** When the current flight launched. */
	launched_at?: string;
}

export interface PeopleResponse {
	people: Person[];
}

export interface LaunchResult {
	id: string;
	name: string;
	mission: string | null;
	launched_at: string;
	/** "success", "partial_failure", "failure", "in_flight" or "unconfirmed". Others may be added. */
	outcome: string;
	provider: string | null;
	vehicle: string | null;
	pad: string | null;
	location: string | null;
	orbit: string | null;
	mission_description: string | null;
	failure_reason: string | null;
}

export interface LaunchResultsResponse {
	updated_at: string;
	/** Newest first. */
	launches: LaunchResult[];
}
