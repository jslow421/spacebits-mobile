// The parts of the SpaceBits-services responses that the app reads.

export interface Place {
	name: string | null;
	country: string | null;
	state_name?: string | null;
}

export interface Launch {
	id: number;
	name: string | null;
	provider: { name: string | null } | null;
	vehicle: { name: string | null } | null;
	pad: { name: string | null; location: Place | null } | null;
	missions: { id: number; name: string | null; description: string | null }[] | null;
	launch_description: string | null;
	mission_description: string | null;
	/** Exact liftoff time. Null until the provider commits to one. */
	t0: string | null;
	win_open: string | null;
	win_close: string | null;
	/** Unix time in seconds that orders the schedule, set even when the exact time isn't known. */
	sort_date: string | null;
	/** Date for display, which can be vague, such as "Jan" or "Q1 2027". */
	date_str: string | null;
	weather_condition: string | null;
	weather_temp: number | null;
	weather_wind_mph: number | null;
}

export interface LaunchesResponse {
	/** When the backend last fetched the schedule, as an RFC 3339 time in UTC. */
	collected_at?: string;
	launches: { result: Launch[] };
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
