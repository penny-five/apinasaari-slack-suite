import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { EvidenceGatherer } from "./evidence";

const silentLogger = createLogger({ level: "silent", bindings: { component: "evidence-test" } });

describe("EvidenceGatherer", () => {
  it("queries Wikipedia and Wikidata in parallel, and adds CrossRef only for science_health claims", async () => {
    const requestedHosts: string[] = [];
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      requestedHosts.push(url.hostname);

      if (url.hostname === "fi.wikipedia.org" && url.searchParams.get("list") === "search") {
        return new Response(
          JSON.stringify({ query: { search: [{ pageid: 1, title: "Kofeiini" }] } }),
          {
            status: 200,
          },
        );
      }
      if (url.hostname === "fi.wikipedia.org") {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                "1": {
                  pageid: 1,
                  title: "Kofeiini",
                  extract: "Kofeiini on piriste.",
                  fullurl: "https://fi.wikipedia.org/wiki/Kofeiini",
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.hostname === "www.wikidata.org") {
        return new Response(
          JSON.stringify({
            search: [{ id: "Q60235", label: "kofeiini", description: "kemiallinen yhdiste" }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          message: {
            items: [
              {
                DOI: "10.1000/test-doi",
                title: ["Caffeine Study"],
                "container-title": ["Sleep"],
                published: { "date-parts": [[2024]] },
              },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const gatherer = new EvidenceGatherer({ fetchFn: fetchMock, logger: silentLogger });

    const generalItems = await gatherer.gather({ queries: ["kofeiini"], claimDomain: "general" });
    expect(generalItems.map((item) => item.sourceType)).toEqual(["wikipedia", "wikidata"]);
    expect(requestedHosts).not.toContain("api.crossref.org");

    const scienceItems = await gatherer.gather({
      queries: ["kofeiini"],
      claimDomain: "science_health",
    });
    expect(scienceItems.map((item) => item.sourceType)).toEqual([
      "wikipedia",
      "wikidata",
      "crossref",
    ]);
    expect(requestedHosts).toContain("api.crossref.org");
  });
});
