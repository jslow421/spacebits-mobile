import { Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { neoFeed } from "@/api/feeds";
import type { NearEarthObject } from "@/api/models";
import { closestObject, describeObject } from "@/lib/asteroids";
import { formatDayAndTime } from "@/lib/format";

import { FeedContent } from "./feed-screen";
import { TonightSection, tonightStyles } from "./tonight-section";

function Closest({ objects, loadedAt }: { objects: NearEarthObject[]; loadedAt: number }) {
	const object = closestObject(objects);
	if (!object) {
		return (
			<Text style={tonightStyles.text}>
				{objects.length
					? "The feed gives no miss distance for any object."
					: "No near-Earth objects are listed in the feed."}
			</Text>
		);
	}
	return (
		<View style={tonightStyles.card} accessible>
			<Text style={tonightStyles.title}>{object.name || "Unnamed object"}</Text>
			<Text style={tonightStyles.value}>{describeObject(object)}</Text>
			{object.is_potentially_hazardous_asteroid && (
				<Text style={tonightStyles.warning}>Potentially hazardous</Text>
			)}
			{/* A response kept after a failed refresh can be from an earlier day. */}
			<Text style={tonightStyles.footnote}>
				From the near-Earth object feed loaded {formatDayAndTime(loadedAt)}.
			</Text>
		</View>
	);
}

export function TonightAsteroid() {
	const state = useFeed(neoFeed);

	return (
		<TonightSection title="Closest asteroid" more={{ label: "All asteroids", href: "/asteroids" }}>
			<FeedContent feed={neoFeed} state={state} subject="asteroid feed" compact>
				{({ data }) => <Closest objects={data.near_earth_objects} loadedAt={state.loadedAt!} />}
			</FeedContent>
		</TonightSection>
	);
}
