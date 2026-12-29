import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { WikipediaClient } from "./wikipedia";

const silentLogger = createLogger({ level: "silent", bindings: { component: "wiki-test" } });

describe("WikipediaClient", () => {
  it("queries fi.wikipedia.org first and returns normalized EvidenceItems", async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get("list") === "search") {
        return new Response(
          JSON.stringify({ query: { search: [{ pageid: 42, title: "Suomi" }] } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              "42": {
                pageid: 42,
                title: "Suomi",
                extract: "Suomi liittyi Euroopan unioniin vuonna 1995.",
                fullurl: "https://fi.wikipedia.org/wiki/Suomi",
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new WikipediaClient({ fetchFn: fetchMock, logger: silentLogger });
    const items = await client.lookup(["Suomi Euroopan unioni"]);

    expect(items).toEqual([
      {
        sourceType: "wikipedia",
        sourceLabel: "Wikipedia",
        title: "Suomi",
        snippet: "Suomi liittyi Euroopan unioniin vuonna 1995.",
        url: "https://fi.wikipedia.org/wiki/Suomi",
      },
    ]);
  });

  it("falls back to en.wikipedia.org when Finnish search has no hits and degrades gracefully on errors", async () => {
    const fallbackFetch: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "fi.wikipedia.org") {
        return new Response(JSON.stringify({ query: { search: [] } }), { status: 200 });
      }
      if (url.searchParams.get("list") === "search") {
        return new Response(
          JSON.stringify({ query: { search: [{ pageid: 7, title: "Finland" }] } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              "7": {
                pageid: 7,
                title: "Finland",
                extract: "Finland joined the EU in 1995.",
                fullurl: "https://en.wikipedia.org/wiki/Finland",
              },
            },
          },
        }),
        { status: 200 },
      );
    });

    const client = new WikipediaClient({ fetchFn: fallbackFetch, logger: silentLogger });
    const items = await client.lookup(["Finland EU"]);
    expect(items[0]?.sourceLabel).toBe("Wikipedia (EN)");

    const errorClient = new WikipediaClient({
      fetchFn: vi.fn().mockRejectedValue(new Error("network down")),
      logger: silentLogger,
    });
    expect(await errorClient.lookup(["anything"])).toEqual([]);
  });
});
