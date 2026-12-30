import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../lib/logger";
import { EvidenceToolkit } from "./evidence-toolkit";
import { FactChecker } from "./fact-checker";

const silentLogger = createLogger({
  level: "silent",
  bindings: { component: "fact-checker-test" },
});

describe("FactChecker", () => {
  it("runs agentic tool-calling loop across sub-claims and synthesizes one cohesive report", async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input));
      if (
        url.hostname === "fi.wikipedia.org" &&
        url.searchParams.get("titles") === "Suurkaupunki"
      ) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                "10": {
                  pageid: 10,
                  title: "Suurkaupunki",
                  extract: "Suurkaupungilla tarkoitetaan yleensä yli 100 000 asukkaan kaupunkia.",
                  fullurl: "https://fi.wikipedia.org/wiki/Suurkaupunki",
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              "20": {
                pageid: 20,
                title: "Tampere",
                extract: "Tampere on sisämaakaupunki Pirkanmaalla, ja sen väkiluku on yli 250 000.",
                fullurl: "https://fi.wikipedia.org/wiki/Tampere",
              },
            },
          },
        }),
        { status: 200 },
      );
    });

    const mockRun = vi
      .fn()
      // Round 1: parallel tool calls for both sub-claims
      .mockResolvedValueOnce({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: [
                {
                  id: "tc_def",
                  type: "function",
                  function: {
                    name: "read_wikipedia_article",
                    arguments: JSON.stringify({ title: "Suurkaupunki", language: "fi" }),
                  },
                },
                {
                  id: "tc_city",
                  type: "function",
                  function: {
                    name: "read_wikipedia_article",
                    arguments: JSON.stringify({
                      title: "Tampere",
                      language: "fi",
                      searchTerm: "väkiluku",
                    }),
                  },
                },
              ],
            },
          },
        ],
      })
      // Round 2: research complete, no more tool calls
      .mockResolvedValueOnce({
        choices: [
          {
            finish_reason: "stop",
            message: { content: "Riittävät tiedot kerätty molemmista osaväitteistä." },
          },
        ],
      })
      // Final cohesive JSON synthesis
      .mockResolvedValueOnce({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                verdict: "sekoitus",
                explanation:
                  "Tampere ylittää selvästi yleisen 100 000 asukkaan suurkaupunkirajan yli 250 000 asukkaallaan, mutta se on sisämaakaupunki eikä rannikkokaupunki!",
                usedUrls: [
                  "https://fi.wikipedia.org/wiki/Suurkaupunki",
                  "https://fi.wikipedia.org/wiki/Tampere",
                  "https://hallucinated.example.com/fake",
                ],
              }),
            },
          },
        ],
      });

    const mockAi = { run: mockRun } as unknown as Ai;
    const toolkit = new EvidenceToolkit({ fetchFn: fetchMock, logger: silentLogger });
    const checker = new FactChecker();

    const outcome = await checker.verify(mockAi, {
      summaryClaim: "Tampere on suurkaupunki ja rannikkokaupunki.",
      isImplicit: false,
      subClaims: [
        {
          proposition: "Tampere täyttää suurkaupungin määritelmän.",
          kind: "implicit",
          operationalization: "Yleinen 100 000 asukkaan raja-arvo.",
        },
        {
          proposition: "Tampere on rannikkokaupunki.",
          kind: "explicit",
          operationalization: "Maantieteellinen sijainti merenrannalla.",
        },
      ],
      toolkit,
    });

    expect(mockRun).toHaveBeenCalledTimes(3);
    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/openai/gpt-oss-120b");
    expect(outcome.researchRounds).toBe(1);
    expect(outcome.toolCallsUsed).toBe(2);
    expect(outcome.result).toEqual({
      verdict: "sekoitus",
      claim: "Tampere on suurkaupunki ja rannikkokaupunki.",
      isImplicit: false,
      explanation:
        "Tampere ylittää selvästi yleisen 100 000 asukkaan suurkaupunkirajan yli 250 000 asukkaallaan, mutta se on sisämaakaupunki eikä rannikkokaupunki.",
      sources: [
        {
          title: "Suurkaupunki",
          sourceLabel: "Wikipedia",
          url: "https://fi.wikipedia.org/wiki/Suurkaupunki",
        },
        {
          title: "Tampere",
          sourceLabel: "Wikipedia",
          url: "https://fi.wikipedia.org/wiki/Tampere",
        },
      ],
    });
  });

  it("proceeds directly to synthesis when model finishes research without calling tools", async () => {
    const mockRun = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [{ finish_reason: "stop", message: { content: "Yleistieto riittää." } }],
      })
      .mockResolvedValueOnce({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                verdict: "sekoitus",
                explanation:
                  "Klikkiotsikointia esiintyy verkkomediassa laajasti, mutta sen määrä vaihtelee julkaisuittain.",
                usedUrls: [],
              }),
            },
          },
        ],
      });

    const toolkit = new EvidenceToolkit({ fetchFn: vi.fn(), logger: silentLogger });
    const checker = new FactChecker();
    const outcome = await checker.verify({ run: mockRun } as unknown as Ai, {
      summaryClaim: "Iltapäivälehdet käyttävät laajasti klikkiotsikoita.",
      isImplicit: true,
      subClaims: [
        {
          proposition: "Iltapäivälehdet käyttävät laajasti klikkiotsikoita.",
          kind: "implicit",
          operationalization: "Mediatutkimus ja klikkiotsikon määritelmä.",
        },
      ],
      toolkit,
    });

    expect(outcome.researchRounds).toBe(0);
    expect(outcome.toolCallsUsed).toBe(0);
    expect(outcome.result.isImplicit).toBe(true);
    expect(outcome.result.verdict).toBe("sekoitus");
    expect(outcome.result.sources).toEqual([]);
  });
});
