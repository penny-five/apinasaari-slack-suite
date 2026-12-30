import { describe, expect, it, vi } from "vitest";
import { MessageAnalyzer } from "./message-analyzer";

describe("MessageAnalyzer", () => {
  it("classifies Finnish messages and unpacks compound insults into neutralized sub-claims", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: JSON.stringify({
              categories: ["ragebait", "logicalFallacy", "ragebait"],
              summaryClaim: "Esimerkkihenkilö on pienituloinen ja syyllistynyt petoksiin!",
              isImplicit: false,
              subClaims: [
                {
                  proposition: "Esimerkkihenkilö täyttää pienituloisuuden määritelmän.",
                  kind: "implicit",
                  operationalization: "Tilastokeskuksen pienituloisuusraja.",
                },
                {
                  proposition: "Esimerkkihenkilö on syyllistynyt petoksiin.",
                  kind: "explicit",
                  operationalization: "Julkiset tuomiot ja viranomaispäätökset.",
                },
              ],
            }),
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const analyzer = new MessageAnalyzer();
    const result = await analyzer.analyze(mockAi, {
      text: "Esimerkkihenkilö on rutiköyhä huijari",
    });

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/openai/gpt-oss-120b");
    expect(result).toEqual({
      categories: ["ragebait", "logicalFallacy"],
      summaryClaim: "Esimerkkihenkilö on pienituloinen ja syyllistynyt petoksiin.",
      isImplicit: false,
      subClaims: [
        {
          proposition: "Esimerkkihenkilö täyttää pienituloisuuden määritelmän.",
          kind: "implicit",
          operationalization: "Tilastokeskuksen pienituloisuusraja.",
        },
        {
          proposition: "Esimerkkihenkilö on syyllistynyt petoksiin.",
          kind: "explicit",
          operationalization: "Julkiset tuomiot ja viranomaispäätökset.",
        },
      ],
    });
  });

  it("extracts implicit claims and passes context and image descriptions into the prompt", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: JSON.stringify({
              categories: ["satire", "cynicism", "polarization"],
              summaryClaim: "Iltapäivälehdet käyttävät laajasti klikkiotsikoita.",
              isImplicit: true,
              subClaims: [],
            }),
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const analyzer = new MessageAnalyzer();
    const result = await analyzer.analyze(mockAi, {
      text: "kiva että joku sentään tasapainottaa iltapäivälehtien klikkiotsikointia",
      imageDescription: "Kuvakaappaus uutisotsikosta.",
      contextLines: ["Botti: Aiempi analyysi"],
    });

    const callInput = mockRun.mock.calls[0]?.[1] as { messages: Array<{ content: string }> };
    expect(callInput.messages[1]?.content).toContain("<konteksti>");
    expect(callInput.messages[1]?.content).toContain("Botti: Aiempi analyysi");
    expect(callInput.messages[1]?.content).toContain("<kuvakuvaus>");

    expect(result.isImplicit).toBe(true);
    expect(result.subClaims).toEqual([
      {
        proposition: "Iltapäivälehdet käyttävät laajasti klikkiotsikoita.",
        kind: "implicit",
        operationalization: null,
      },
    ]);
  });

  it("returns empty claims for non-factual messages and rejects completely empty input", async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                categories: ["nostalgia"],
                summaryClaim: null,
                isImplicit: false,
                subClaims: [],
              }),
            },
          },
        ],
      }),
    } as unknown as Ai;

    const analyzer = new MessageAnalyzer();
    const result = await analyzer.analyze(mockAi, { text: "Oi niitä aikoja" });
    expect(result).toEqual({
      categories: ["nostalgia"],
      summaryClaim: null,
      isImplicit: false,
      subClaims: [],
    });

    await expect(analyzer.analyze(mockAi, { text: "   " })).rejects.toThrow(
      "requires non-empty text or image description",
    );
  });
});
