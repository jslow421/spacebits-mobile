import { StyleSheet, Text, View } from "react-native";

import { useFeed } from "@/api/feed";
import { peopleFeed } from "@/api/feeds";
import { FeedScreen } from "@/components/feed-screen";
import { useNow } from "@/components/use-now";
import { byStation, personDetails } from "@/lib/people";
import { colors } from "@/theme";

export default function PeopleScreen() {
	const state = useFeed(peopleFeed);
	const now = useNow();

	return (
		<FeedScreen feed={peopleFeed} state={state} subject="list of people in space">
			{({ people }) => (
				<>
					<Text style={styles.summary}>
						{people.length === 1
							? "1 person is in space right now."
							: `${people.length} people are in space right now.`}
					</Text>
					{byStation(people).map((station) => (
						<View key={station.name} style={styles.station}>
							<Text accessibilityRole="header" style={styles.heading}>
								{station.name}
							</Text>
							<View style={styles.list}>
								{station.people.map((person, index) => {
									const details = personDetails(person, now);
									return (
										<View
											key={person.name}
											accessible
											accessibilityLabel={[person.name, ...details]
												.join(", ")
												.replace(/\s·\s/g, ", ")
												.replace(/\s/g, " ")}
											style={[styles.row, index > 0 && styles.divider]}
										>
											<Text style={styles.name}>{person.name}</Text>
											{details.map((line) => (
												<Text key={line} style={styles.detail}>
													{line}
												</Text>
											))}
										</View>
									);
								})}
							</View>
						</View>
					))}
				</>
			)}
		</FeedScreen>
	);
}

const styles = StyleSheet.create({
	summary: { color: colors.muted, fontSize: 15, lineHeight: 21 },
	station: { gap: 8 },
	heading: { color: colors.text, fontSize: 20, fontWeight: "700" },
	list: {
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.border,
		backgroundColor: colors.surface,
	},
	row: { padding: 16, gap: 4 },
	divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
	name: { color: colors.text, fontSize: 16, fontWeight: "600" },
	detail: { color: colors.muted, fontSize: 15, lineHeight: 21 },
});
