import { describe, expect, it, vi } from "vitest";
import { ClaimExtractor } from "./claim-extractor";

describe("ClaimExtractor", () => {
  it("routes text-only messages with context to glm-4.7-flash and extracts claim + domain + queries", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              claim: "Suomi liittyi Euroopan unioniin vuonna 1998!",
              claimDomain: "history_politics",
              searchQueries: ["Suomi Euroopan unioni", "Suomi Euroopan unioni", "Finland EU"],
            }),
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const extractor = new ClaimExtractor();
    const extracted = await extractor.extract(mockAi, {
      text: "Ei kun se oli 1998",
      images: [],
      contextLines: ["Osallistuja A: Milloin Suomi liittyi EU:hun?"],
    });

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/zai-org/glm-4.7-flash");
    const callInput = mockRun.mock.calls[0]?.[1] as { messages: Array<{ content: string }> };
    expect(callInput.messages[1]?.content).toContain("<konteksti>");
    expect(extracted).toEqual({
      claim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
      claimDomain: "history_politics",
      searchQueries: ["Suomi Euroopan unioni", "Finland EU"],
    });
  });

  it("routes multimodal messages to gemma-4 and returns null when no claim is found", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({ claim: null, claimDomain: "general", searchQueries: [] }),
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const extractor = new ClaimExtractor();
    const extracted = await extractor.extract(mockAi, {
      images: [{ bytes: new Uint8Array([1, 2]), mimeType: "image/jpeg" }],
    });

    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(extracted).toBeNull();
  });
});
