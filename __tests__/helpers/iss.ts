import { utcMillis, type IssFeed } from "@/lib/iss/feed";

import reference from "../fixtures/iss/astropy-reference.json";
import fixture from "../fixtures/iss/nasa-2026-12-18.json";

export { reference };
export const feed = fixture as unknown as IssFeed;
export const chicago = reference.chicago.location;
export const sydney = reference.sydney.location;
/** The fixture's trajectory runs for a day from here. */
export const start = utcMillis(feed.validFromUtc);
export const end = utcMillis(feed.validUntilUtc);
