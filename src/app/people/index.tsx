import { useFeed } from "@/api/feed";
import { peopleFeed } from "@/api/feeds";
import { FeedScreen } from "@/components/feed-screen";
import { SimpleList } from "@/components/simple-list";

export default function PeopleScreen() {
	const state = useFeed(peopleFeed);
	return (
		<FeedScreen feed={peopleFeed} state={state} subject="list of people in space">
			{({ people }) => (
				<SimpleList
					summary={
						people.length === 1
							? "1 person is in space right now."
							: `${people.length} people are in space right now.`
					}
					items={people.map(({ name, craft }) => ({ key: name, title: name, detail: craft }))}
				/>
			)}
		</FeedScreen>
	);
}
