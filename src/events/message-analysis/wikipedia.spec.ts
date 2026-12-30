import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { WikipediaClient } from "./wikipedia";

const silentLogger = createLogger({ level: "silent", bindings: { component: "wiki-test" } });

describe("WikipediaClient", () => {
  it("searches Wikipedia and strips HTML markup from snippets", async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("fi.wikipedia.org");
      expect(url.searchParams.get("list")).toBe("search");
      expect(url.searchParams.get("srprop")).toBe("snippet");
      return new Response(
        JSON.stringify({
          query: {
            search: [
              {
                title: "Helsinki",
                snippet:
                  'Helsingin <span class="searchmatch">Suomenlinna</span> on merilinnoitus &amp; maailmanperintökohde.',
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new WikipediaClient({ fetchFn: fetchMock, logger: silentLogger });
    const hits = await client.search("Helsinki Suomenlinna", "fi");

    expect(hits).toEqual([
      {
        title: "Helsinki",
        snippet: "Helsingin Suomenlinna on merilinnoitus & maailmanperintökohde.",
        language: "fi",
      },
    ]);
  });

  it("reads article intro by default and extracts focused window when searchTerm is provided", async () => {
    const longLead = "A".repeat(1200);
    const targetSentence = "Suomenlinna liitettiin Unescon maailmanperintöluetteloon vuonna 1991.";
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      const isIntroOnly = url.searchParams.get("exintro") === "1";
      const extract = isIntroOnly
        ? "Helsinki on Suomen pääkaupunki."
        : `${longLead} ${targetSentence} ${"B".repeat(1200)}`;
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              "42": {
                pageid: 42,
                title: "Helsinki",
                extract,
                fullurl: "https://fi.wikipedia.org/wiki/Helsinki",
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new WikipediaClient({ fetchFn: fetchMock, logger: silentLogger });

    const intro = await client.readArticle({ title: "Helsinki", language: "fi" });
    expect(intro).toEqual({
      sourceType: "wikipedia",
      sourceLabel: "Wikipedia",
      title: "Helsinki",
      snippet: "Helsinki on Suomen pääkaupunki.",
      url: "https://fi.wikipedia.org/wiki/Helsinki",
    });

    const passage = await client.readArticle({
      title: "Helsinki",
      language: "fi",
      searchTerm: "Suomenlinna",
    });
    expect(passage?.snippet).toContain(targetSentence);
    expect(passage?.snippet.startsWith("…")).toBe(true);
  });

  it("degrades gracefully on network errors", async () => {
    const client = new WikipediaClient({
      fetchFn: vi.fn().mockRejectedValue(new Error("network down")),
      logger: silentLogger,
    });
    expect(await client.search("anything", "en")).toEqual([]);
    expect(await client.readArticle({ title: "anything", language: "en" })).toBeNull();
  });
});
