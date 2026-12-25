import { createFeed } from "./feed";
import type { LaunchesResponse, NeoResponse, PeopleResponse } from "./models";

export const launchesFeed = createFeed<LaunchesResponse>("/upcomingLaunches", (data) =>
	Array.isArray(data?.launches?.result),
);

export const neoFeed = createFeed<NeoResponse>("/neo", (data) => Array.isArray(data?.data?.near_earth_objects), {
	needsApiKey: true,
});

export const peopleFeed = createFeed<PeopleResponse>("/people", (data) => Array.isArray(data?.people));
