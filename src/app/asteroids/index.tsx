import { useFeed } from "@/api/feed";
import { neoFeed } from "@/api/feeds";
import type { NearEarthObject } from "@/api/models";
import { FeedScreen } from "@/components/feed-screen";
import { SimpleList } from "@/components/simple-list";
import { diameter, missDistance } from "@/lib/asteroids";
import { formatWhole } from "@/lib/format";

function describe(object: NearEarthObject): string {
	const distance = missDistance(object);
	const size = diameter(object);
	return [
		Number.isFinite(distance) ? `Misses Earth by ${formatWhole(distance)} mi` : "Miss distance unknown",
		size && `${size} across`,
	]
		.filter(Boolean)
		.join("\n");
}

export default function AsteroidsScreen() {
	const state = useFeed(neoFeed);
	return (
		<FeedScreen feed={neoFeed} state={state} subject="asteroid feed">
			{({ data: { near_earth_objects: objects } }) => (
				<SimpleList
					summary={
						objects.length
							? `${objects.length} near-Earth ${objects.length === 1 ? "object" : "objects"} in today’s feed, closest first.`
							: "No near-Earth objects are listed today."
					}
					items={[...objects]
						.sort((a, b) => (missDistance(a) < missDistance(b) ? -1 : 1))
						.map((object, index) => ({
							key: object.id ?? String(index),
							title: object.name || "Unnamed object",
							detail: describe(object),
							flag: object.is_potentially_hazardous_asteroid ? "Potentially hazardous" : undefined,
						}))}
				/>
			)}
		</FeedScreen>
	);
}
