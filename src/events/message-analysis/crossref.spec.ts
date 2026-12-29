import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { CrossRefClient } from "./crossref";

const silentLogger = createLogger({ level: "silent", bindings: { component: "crossref-test" } });

describe("CrossRefClient", () => {
  it("maps peer-reviewed works with stripped JATS abstract and DOI URL", async () => {
    const fetchMock: typeof fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          message: {
            items: [
              {
                DOI: "10.1038/s41586-023-00001-x",
                title: ["Effects of Caffeine on Sleep"],
                "container-title": ["Nature"],
                published: { "date-parts": [[2023, 5, 1]] },
                abstract: "<jats:p>Caffeine reduces <i>deep sleep</i> duration.</jats:p>",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new CrossRefClient({ fetchFn: fetchMock, logger: silentLogger });
    const items = await client.lookup(["caffeine sleep"]);

    expect(items).toEqual([
      {
        sourceType: "crossref",
        sourceLabel: "Nature, 2023",
        title: "Effects of Caffeine on Sleep",
        snippet: "Caffeine reduces deep sleep duration.",
        url: "https://doi.org/10.1038/s41586-023-00001-x",
      },
    ]);
  });

  it("degrades gracefully on HTTP errors", async () => {
    const client = new CrossRefClient({
      fetchFn: vi.fn().mockResolvedValue(new Response("err", { status: 503 })),
      logger: silentLogger,
    });
    expect(await client.lookup(["caffeine"])).toEqual([]);
  });
});
