import { describe, expect, it, vi } from "vitest";
import { FactChecker } from "./fact-checker";

describe("FactChecker", () => {
  it("returns Snopes-style Finnish verdict and filters out hallucinated source URLs", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              verdict: "enimmakseen_epatotta",
              explanation: "Suomi liittyi Euroopan unioniin vuonna 1995, ei 1998!",
              usedUrls: [
                "https://fi.wikipedia.org/wiki/Suomi",
                "https://www.wikidata.org/wiki/Q33",
                "https://hallucinated.example.com/fake",
              ],
            }),
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const checker = new FactChecker();
    const result = await checker.verify(mockAi, {
      claim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
      evidence: [
        {
          sourceType: "wikipedia",
          sourceLabel: "Wikipedia",
          title: "Suomi",
          snippet: "Suomi liittyi Euroopan unioniin vuonna 1995.",
          url: "https://fi.wikipedia.org/wiki/Suomi",
        },
        {
          sourceType: "wikidata",
          sourceLabel: "Wikidata",
          title: "Suomi",
          snippet: "Suomi (Q33): valtio Pohjois-Euroopassa",
          url: "https://www.wikidata.org/wiki/Q33",
        },
      ],
    });

    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(result).toEqual({
      verdict: "enimmakseen_epatotta",
      claim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
      explanation: "Suomi liittyi Euroopan unioniin vuonna 1995, ei 1998.",
      sources: [
        { title: "Suomi", sourceLabel: "Wikipedia", url: "https://fi.wikipedia.org/wiki/Suomi" },
        { title: "Suomi", sourceLabel: "Wikidata", url: "https://www.wikidata.org/wiki/Q33" },
      ],
    });
  });
});
