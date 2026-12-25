import { createFeed } from "@/api/feed";

import { jsonResponse } from "./helpers/fixtures";

interface Items {
	items: number[];
}

const isValid = (data: Items) => Array.isArray(data?.items);
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>();

beforeEach(() => {
	globalThis.fetch = fetchMock as typeof fetch;
	fetchMock.mockReset();
	jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe("createFeed", () => {
	it("loads data and tells subscribers", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ items: [1] }));
		const feed = createFeed<Items>("/items", isValid);
		const listener = jest.fn();
		feed.subscribe(listener);

		await feed.refresh();

		expect(feed.getState()).toMatchObject({ data: { items: [1] }, isLoading: false, failed: false });
		expect(feed.getState().loadedAt).toEqual(expect.any(Number));
		expect(listener).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0][0]).toMatch(/\/items$/);
		expect(fetchMock.mock.calls[0][1]?.headers).toBeUndefined();
	});

	it("sends the API key only when asked to", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ items: [] }));
		await createFeed<Items>("/items", isValid, { needsApiKey: true }).refresh();

		expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ "x-api-key": expect.any(String) });
	});

	it.each([
		["a network error", () => Promise.reject(new Error("offline"))],
		["an error status", async () => jsonResponse({ items: [] }, 500)],
		["an unexpected shape", async () => jsonResponse({ message: "Forbidden" })],
	])("keeps the previous data after %s", async (_, fail) => {
		fetchMock.mockResolvedValueOnce(jsonResponse({ items: [1] })).mockImplementationOnce(fail);
		const feed = createFeed<Items>("/items", isValid);

		await feed.refresh();
		await feed.refresh();

		expect(feed.getState()).toMatchObject({ data: { items: [1] }, isLoading: false, failed: true });
	});

	it("shares a request that is in flight, then allows another", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ items: [] }));
		const feed = createFeed<Items>("/items", isValid);

		const first = feed.refresh();
		expect(feed.refresh()).toBe(first);
		await first;
		expect(fetchMock).toHaveBeenCalledTimes(1);

		await feed.refresh();
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("refreshes only when the data is stale", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ items: [] }));
		const clock = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
		const feed = createFeed<Items>("/items", isValid);
		await feed.refresh();

		feed.refreshIfStale();
		expect(fetchMock).toHaveBeenCalledTimes(1);

		clock.mockReturnValue(1_000_000 + 5 * 60_000 + 1);
		feed.refreshIfStale();
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});
