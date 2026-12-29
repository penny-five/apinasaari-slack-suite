import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { WikidataClient } from "./wikidata";

const silentLogger = createLogger({ level: "silent", bindings: { component: "wikidata-test" } });

describe("WikidataClient", () => {
  it("queries fi Wikidata first and falls back to en when empty", async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get("language") === "fi") {
        return new Response(JSON.stringify({ search: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          search: [
            {
              id: "Q33",
              label: "Finland",
              description: "country in Northern Europe",
            },
          ],
        }),
        { status: 200 },
      );
    });

    const client = new WikidataClient({ fetchFn: fetchMock, logger: silentLogger });
    const items = await client.lookup(["Finland"]);

    expect(items).toEqual([
      {
        sourceType: "wikidata",
        sourceLabel: "Wikidata",
        title: "Finland",
        snippet: "Finland (Q33): country in Northern Europe",
        url: "https://www.wikidata.org/wiki/Q33",
      },
    ]);
  });

  it("degrades gracefully on network errors", async () => {
    const client = new WikidataClient({
      fetchFn: vi.fn().mockRejectedValue(new Error("timeout")),
      logger: silentLogger,
    });
    expect(await client.lookup(["Finland"])).toEqual([]);
  });
});
