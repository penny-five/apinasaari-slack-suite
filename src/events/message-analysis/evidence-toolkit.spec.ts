import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { EvidenceToolkit } from "./evidence-toolkit";

const silentLogger = createLogger({ level: "silent", bindings: { component: "toolkit-test" } });

describe("EvidenceToolkit", () => {
  it("executes Wikipedia, Wikidata, and CrossRef tools and registers verified URLs", async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "fi.wikipedia.org" && url.searchParams.get("list") === "search") {
        return new Response(
          JSON.stringify({
            query: {
              search: [
                { title: "Kofeiini", snippet: "Kofeiini on keskushermostoa piristävä aine." },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.hostname === "fi.wikipedia.org") {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                "10": {
                  pageid: 10,
                  title: "Kofeiini",
                  extract: "Kofeiini on luonnollinen alkaloidi, jota esiintyy kahvipavuissa.",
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
            search: [{ id: "Q33", label: "Suomi", description: "valtio Pohjois-Euroopassa" }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          message: {
            items: [
              {
                DOI: "10.1000/caffeine-study",
                title: ["Caffeine Metabolism Review"],
                "container-title": ["Sleep"],
                published: { "date-parts": [[2022]] },
              },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const toolkit = new EvidenceToolkit({ fetchFn: fetchMock, logger: silentLogger });
    expect(toolkit.getToolDefinitions()).toHaveLength(4);

    const searchOut = JSON.parse(
      await toolkit.executeToolCall({
        id: "c1",
        name: "search_wikipedia",
        argumentsJson: JSON.stringify({ query: "Kofeiini", language: "fi" }),
      }),
    ) as { hits: Array<{ title: string }> };
    expect(searchOut.hits[0]?.title).toBe("Kofeiini");

    const articleOut = JSON.parse(
      await toolkit.executeToolCall({
        id: "c2",
        name: "read_wikipedia_article",
        argumentsJson: JSON.stringify({ title: "Kofeiini", language: "fi" }),
      }),
    ) as { article: { url: string } };
    expect(articleOut.article.url).toBe("https://fi.wikipedia.org/wiki/Kofeiini");
    expect(toolkit.getVerifiedEvidence("https://fi.wikipedia.org/wiki/Kofeiini")?.title).toBe(
      "Kofeiini",
    );

    await toolkit.executeToolCall({
      id: "c3",
      name: "search_wikidata",
      argumentsJson: JSON.stringify({ query: "Suomi" }),
    });
    expect(toolkit.getVerifiedEvidence("https://www.wikidata.org/wiki/Q33")?.sourceLabel).toBe(
      "Wikidata",
    );

    await toolkit.executeToolCall({
      id: "c4",
      name: "search_crossref",
      argumentsJson: JSON.stringify({ query: "caffeine metabolism" }),
    });
    expect(toolkit.getVerifiedEvidence("https://doi.org/10.1000/caffeine-study")?.sourceLabel).toBe(
      "Sleep, 2022",
    );
    expect(toolkit.getToolCallCount()).toBe(4);
  });

  it("handles invalid arguments and enforces MAX_TOOL_CALLS cap", async () => {
    const toolkit = new EvidenceToolkit({
      fetchFn: vi.fn().mockResolvedValue(new Response(JSON.stringify({ query: { search: [] } }))),
      logger: silentLogger,
    });

    const badJson = JSON.parse(
      await toolkit.executeToolCall({ id: "b1", name: "search_wikipedia", argumentsJson: "{" }),
    ) as { error: string };
    expect(badJson.error).toContain("Virheelliset JSON-argumentit");

    const unknownTool = JSON.parse(
      await toolkit.executeToolCall({ id: "b2", name: "does_not_exist", argumentsJson: "{}" }),
    ) as { error: string };
    expect(unknownTool.error).toContain("Tuntematon työkalu");

    for (let i = 2; i < EvidenceToolkit.MAX_TOOL_CALLS; i += 1) {
      await toolkit.executeToolCall({
        id: `c${i}`,
        name: "search_wikipedia",
        argumentsJson: JSON.stringify({ query: "test" }),
      });
    }

    const capped = JSON.parse(
      await toolkit.executeToolCall({
        id: "over",
        name: "search_wikipedia",
        argumentsJson: JSON.stringify({ query: "one too many" }),
      }),
    ) as { error: string };
    expect(capped.error).toContain("enimmäismäärä täyttyi");
  });
});
