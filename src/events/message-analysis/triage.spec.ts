import { describe, expect, it, vi } from "vitest";
import { ClefTriage } from "./triage";

describe("ClefTriage", () => {
  it("evaluates all 26 categories + hasFactualClaim, sorts top 4 >= 0.65, and encodes images", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      model: "clef-flash",
      answers: {
        hateSpeech: { type: "noul", noul: 0.05 },
        masculinity: { type: "noul", noul: 0.82 },
        autismSpectrum: { type: "noul", noul: 0.91 },
        elitism: { type: "noul", noul: 0.74 },
        trivia: { type: "noul", noul: 0.88 },
        ragebait: { type: "noul", noul: 0.69 },
        satire: { type: "noul", noul: 0.1 },
        hasFactualClaim: { type: "noul", noul: 0.78 },
      },
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const triage = new ClefTriage();
    const result = await triage.evaluate(mockAi, {
      text: "  Suomi liittyi EU:hun vuonna 1998  ",
      images: [{ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" }],
    });

    expect(mockRun).toHaveBeenCalledTimes(1);
    const [model, payload] = mockRun.mock.calls[0] as [
      string,
      {
        model: string;
        state: string;
        questions: Record<string, unknown>;
        images?: Array<{ content_type: string; base64: string }>;
      },
    ];
    expect(model).toBe("@cf/cloudflare/clef-flash");
    expect(payload.model).toBe("clef-flash");
    expect(payload.state).toBe("Suomi liittyi EU:hun vuonna 1998");
    expect(Object.keys(payload.questions)).toHaveLength(27);
    expect(payload.images).toEqual([{ content_type: "image/png", base64: "AQID" }]);

    // Sorted descending and capped at top 4 (ragebait 0.69 dropped)
    expect(result.categories).toEqual(["autismSpectrum", "trivia", "masculinity", "elitism"]);
    expect(result.shouldFactCheck).toBe(true);
  });

  it("suppresses fact-checking when satire guard triggers (>= 0.70)", async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        answers: {
          satire: { type: "noul", noul: 0.85 },
          hasFactualClaim: { type: "noul", noul: 0.75 },
        },
      }),
    } as unknown as Ai;

    const triage = new ClefTriage();
    const result = await triage.evaluate(mockAi, { text: "Maa on litteä t. NASA", images: [] });

    expect(result.categories).toEqual(["satire"]);
    expect(result.shouldFactCheck).toBe(false);
  });

  it("escalates to fact-checking when an epistemic category like propaganda triggers", async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        answers: {
          propaganda: { type: "noul", noul: 0.78 },
          satire: { type: "noul", noul: 0.1 },
          hasFactualClaim: { type: "noul", noul: 0.3 },
        },
      }),
    } as unknown as Ai;

    const triage = new ClefTriage();
    const result = await triage.evaluate(mockAi, { text: "Euroopan vasemmisto...", images: [] });

    expect(result.categories).toEqual(["propaganda"]);
    expect(result.shouldFactCheck).toBe(true);
  });

  it("rejects empty inputs", async () => {
    const mockAi = { run: vi.fn() } as unknown as Ai;
    const triage = new ClefTriage();
    await expect(triage.evaluate(mockAi, { text: "   ", images: [] })).rejects.toThrow(
      "requires non-empty text or at least one image",
    );
  });
});
