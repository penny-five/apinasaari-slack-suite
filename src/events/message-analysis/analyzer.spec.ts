import { describe, expect, it, vi } from "vitest";
import { MessageAnalyzer } from "./analyzer";

const VALID_JSON_RESPONSE = JSON.stringify({
  hateSpeech: { score: 0, reason: "Viestissä ei esiinny vihapuhetta." },
  homoeroticism: { score: 2, reason: "Sävy on pääosin neutraali." },
  masculinity: { score: 6, reason: "Sisällössä on perinteisiä maskuliinisia teemoja!" },
  autismSpectrum: { score: 3, reason: "Yksityiskohtiin keskittyminen on kohtalaista." },
  ableism: { score: 0, reason: "Ableistista ilmaisua ei havaita." },
});

describe("MessageAnalyzer", () => {
  it("sends text and base64 image_url parts to Gemma 4 and sanitizes justifications", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [{ message: { content: `\`\`\`json\n${VALID_JSON_RESPONSE}\n\`\`\`` } }],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const analyzer = new MessageAnalyzer();
    const result = await analyzer.analyze(mockAi, {
      text: "  Katsokaa tämä kuva  ",
      images: [{ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" }],
    });

    expect(mockRun).toHaveBeenCalledTimes(1);
    const [model, input] = mockRun.mock.calls[0] as [
      string,
      { messages: Array<{ role: string; content: unknown }> },
    ];
    expect(model).toBe("@cf/google/gemma-4-26b-a4b-it");

    const userContent = input.messages[1]?.content as Array<Record<string, unknown>>;
    expect(userContent).toHaveLength(2);
    expect(userContent[0]).toEqual({
      type: "text",
      text: "Analysoi seuraava viesti:\n<viesti>Katsokaa tämä kuva</viesti>",
    });
    expect(userContent[1]).toEqual({
      type: "image_url",
      image_url: { url: "data:image/png;base64,AQID" },
    });

    expect(result.hateSpeech).toEqual({ score: 0, reason: "Viestissä ei esiinny vihapuhetta." });
    expect(result.masculinity).toEqual({
      score: 6,
      reason: "Sisällössä on perinteisiä maskuliinisia teemoja.",
    });
    expect(result.ableism).toEqual({ score: 0, reason: "Ableistista ilmaisua ei havaita." });
  });

  it("supports text-only messages without images", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [{ message: { content: VALID_JSON_RESPONSE } }],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const analyzer = new MessageAnalyzer();
    const result = await analyzer.analyze(mockAi, {
      text: "Pelkkä tekstiviesti",
      images: [],
    });

    expect(result.autismSpectrum.score).toBe(3);
    const [, input] = mockRun.mock.calls[0] as [
      string,
      { messages: Array<{ role: string; content: unknown }> },
    ];
    const userContent = input.messages[1]?.content as Array<Record<string, unknown>>;
    expect(userContent).toHaveLength(1);
  });

  it("rejects empty inputs and out-of-range scores", async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        choices: [
          {
            message: {
              content: JSON.stringify({
                hateSpeech: { score: 11, reason: "Virheellinen arvo." },
                homoeroticism: { score: 0, reason: "Neutraali." },
                masculinity: { score: 0, reason: "Neutraali." },
                autismSpectrum: { score: 0, reason: "Neutraali." },
                ableism: { score: 0, reason: "Neutraali." },
              }),
            },
          },
        ],
      }),
    } as unknown as Ai;

    const analyzer = new MessageAnalyzer();
    await expect(analyzer.analyze(mockAi, { text: "   ", images: [] })).rejects.toThrow(
      "requires non-empty text or at least one image",
    );
    await expect(analyzer.analyze(mockAi, { text: "Testi", images: [] })).rejects.toThrow();
  });
});
