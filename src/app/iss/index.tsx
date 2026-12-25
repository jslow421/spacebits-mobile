import { useFeed } from "@/api/feed";
import { issFeed } from "@/api/feeds";
import { FeedScreen } from "@/components/feed-screen";
import { PassAlerts } from "@/components/pass-alerts";
import { PassList } from "@/components/pass-list";
import { useNow } from "@/components/use-now";
import { ViewingPlace } from "@/components/viewing-place";
import { useIssState } from "@/iss/store";

export default function IssScreen() {
	const feed = useFeed(issFeed);
	const passes = useIssState();
	const now = useNow();
	const { isLoaded, unreadable, place, forecast, failed } = passes;
	// Saved passes show at once. The spinner and "unavailable" are only for when there's nothing to work from.
	const hasSomething = isLoaded && (!place || forecast || failed || feed.data);

	return (
		<FeedScreen
			feed={issFeed}
			// Until there is a place, nothing on screen depends on the trajectory, so a failure isn't worth a notice.
			state={{
				...feed,
				failed: feed.failed && Boolean(place),
				data: hasSomething || unreadable ? passes : undefined,
			}}
			subject="ISS trajectory"
			header={
				isLoaded && (
					<>
						<ViewingPlace place={place} />
						{place && <PassAlerts now={now} />}
					</>
				)
			}
		>
			{(state) => <PassList state={state} now={now} />}
		</FeedScreen>
	);
}
