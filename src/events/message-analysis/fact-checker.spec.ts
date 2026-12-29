import { describe, expect, it, vi } from "vitest";
import { FactChecker } from "./fact-checker";

describe("FactChecker", () => {
  it("returns sanitized Finnish verdict and filters out hallucinated source URLs", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              verdict: "harhaanjohtava",
              explanation: "Suomi liittyi Euroopan unioniin vuonna 1995, ei 1998!",
              usedUrls: [
                "https://fi.wikipedia.org/wiki/Suomi",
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
      articles: [
        {
          title: "Suomi",
          extract: "Suomi liittyi Euroopan unioniin vuonna 1995.",
          url: "https://fi.wikipedia.org/wiki/Suomi",
          language: "fi",
        },
      ],
    });

    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(result).toEqual({
      verdict: "harhaanjohtava",
      claim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
      explanation: "Suomi liittyi Euroopan unioniin vuonna 1995, ei 1998.",
      sources: [{ title: "Suomi", url: "https://fi.wikipedia.org/wiki/Suomi" }],
    });
  });
});
