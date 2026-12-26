import { isIssFeed, type IssFeed } from "@/lib/iss/feed";
import { isWeatherFeed, type WeatherFeed } from "@/lib/space-weather";
import { isDeepSpaceFeed, type DeepSpaceFeed } from "@/lib/voyager";

import { createFeed } from "./feed";
import type { LaunchesResponse, LaunchResultsResponse, NeoResponse, PeopleResponse } from "./models";

export const launchesFeed = createFeed<LaunchesResponse>("/upcomingLaunches", (data) =>
	Array.isArray(data?.launches?.result),
);

export const launchResultsFeed = createFeed<LaunchResultsResponse>(
	"/launch-results",
	(data) => typeof data?.updated_at === "string" && Array.isArray(data.launches),
);

export const neoFeed = createFeed<NeoResponse>("/neo", (data) => Array.isArray(data?.data?.near_earth_objects), {
	needsApiKey: true,
});

export const peopleFeed = createFeed<PeopleResponse>("/people", (data) => Array.isArray(data?.people));

export const spaceWeatherFeed = createFeed<WeatherFeed>("/space-weather", isWeatherFeed);

export const deepSpaceFeed = createFeed<DeepSpaceFeed>("/deep-space", isDeepSpaceFeed);

// About 600 KB, sent uncompressed, and NASA issues a new trajectory only every few days.
export const issFeed = createFeed<IssFeed>("/iss", isIssFeed, { staleAfterMs: 60 * 60_000 });
