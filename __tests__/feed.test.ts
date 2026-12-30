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

	it.each([
		["offline", () => Promise.reject(new Error("offline"))],
		["unavailable", async () => jsonResponse({}, 500)],
		["unavailable", async () => jsonResponse({ message: "Forbidden" })],
	])("says when a failure is %s, if asked", async (problem, fail) => {
		fetchMock.mockImplementationOnce(fail).mockResolvedValue(jsonResponse({ items: [] }));
		const feed = createFeed<Items>("/items", isValid, { detailFailures: true });

		await feed.refresh();
		expect(feed.getState()).toMatchObject({ failed: true, problem });

		await feed.refresh();
		expect(feed.getState().problem).toBeUndefined();
	});

	it.each([
		["60 seconds", undefined, 60_000],
		["longer if asked to", "120", 120_000],
		["no less than 60 seconds", "1", 60_000],
	])("leaves a 503 for %s", async (_, header, delay) => {
		const clock = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
		const headers = new Headers(header ? { "Retry-After": header } : {});
		fetchMock
			.mockResolvedValueOnce(jsonResponse({ items: [1] }))
			.mockResolvedValueOnce({ ...jsonResponse({}, 503), headers } as Response)
			.mockResolvedValue(jsonResponse({ items: [2] }));
		const feed = createFeed<Items>("/items", isValid, { detailFailures: true });
		await feed.refresh();
		await feed.refresh();

		clock.mockReturnValue(1_000_000 + delay - 1);
		await feed.refresh();
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(feed.getState()).toMatchObject({ data: { items: [1] }, failed: true, retryAt: 1_000_000 + delay });

		clock.mockReturnValue(1_000_000 + delay);
		await feed.refresh();
		expect(feed.getState()).toMatchObject({ data: { items: [2] }, failed: false });
		expect(feed.getState().retryAt).toBeUndefined();
	});
});
