/** Parses a time only if it is exact and zoned. A bare date can't drive a countdown. */
export function parseTime(value: string | null | undefined): number | undefined {
	if (!value || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
	const timestamp = Date.parse(value);
	return Number.isFinite(timestamp) ? timestamp : undefined;
}

/** When the backend collected a schedule, if it says. Not every engine parses long fractions of a second. */
export function collectionTime(value: string | undefined): number | undefined {
	return typeof value === "string" ? parseTime(value.replace(/\.\d+/, "")) : undefined;
}
