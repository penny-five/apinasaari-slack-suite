import { describe, expect, it, vi } from "vitest";
import { ClaimExtractor } from "./claim-extractor";

describe("ClaimExtractor", () => {
  it("routes text-only messages to glm-4.7-flash and extracts claim + search queries", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              claim: "Suomi liittyi Euroopan unioniin vuonna 1998!",
              searchQueries: ["Suomi Euroopan unioni", "Suomi Euroopan unioni", "Finland EU"],
            }),
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const extractor = new ClaimExtractor();
    const extracted = await extractor.extract(mockAi, {
      text: "Suomi liittyi EU:hun 1998",
      images: [],
    });

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/zai-org/glm-4.7-flash");
    expect(extracted).toEqual({
      claim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
      searchQueries: ["Suomi Euroopan unioni", "Finland EU"],
    });
  });

  it("routes multimodal messages to gemma-4 and returns null when no claim is found", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ claim: null, searchQueries: [] }) } }],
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
