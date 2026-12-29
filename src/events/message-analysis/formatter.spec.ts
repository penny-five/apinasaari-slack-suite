import { describe, expect, it } from "vitest";
import { MessageAnalysisFormatter } from "./formatter";

describe("MessageAnalysisFormatter", () => {
  it("formats all five scientific indices into Finnish Block Kit report and plain-text fallback", () => {
    const formatter = new MessageAnalysisFormatter();
    const formatted = formatter.format({
      result: {
        hateSpeech: { score: 0, reason: "Ei viitteitä vihapuheesta." },
        homoeroticism: { score: 2, reason: "Sävy on pääosin neutraali." },
        masculinity: { score: 7, reason: "Korostaa perinteisiä maskuliinisia teemoja." },
        autismSpectrum: { score: 3, reason: "Lievää yksityiskohtiin keskittymistä." },
        ableism: { score: 1, reason: "Ei merkittävää ableistista ilmaisua." },
      },
      requestedByUserId: "U123456",
      modelName: "@cf/google/gemma-4-26b-a4b-it",
    });

    expect(formatted.text).toContain("Viestianalyysiraportti");
    expect(formatted.text).toContain("Vihapuheindeksi: 0/10 — Ei viitteitä vihapuheesta.");
    expect(formatted.text).toContain("Homoerotiikkaindeksi: 2/10 — Sävy on pääosin neutraali.");
    expect(formatted.text).toContain(
      "Maskuliinisuusindeksi: 7/10 — Korostaa perinteisiä maskuliinisia teemoja.",
    );
    expect(formatted.text).toContain(
      "Autismikirjoindeksi: 3/10 — Lievää yksityiskohtiin keskittymistä.",
    );
    expect(formatted.text).toContain(
      "Ableismi-indeksi: 1/10 — Ei merkittävää ableistista ilmaisua.",
    );
    expect(formatted.text).not.toContain("!");

    expect(formatted.blocks).toHaveLength(3);
    expect(formatted.blocks[0]).toMatchObject({
      type: "header",
      text: { text: "Viestianalyysiraportti" },
    });
    expect(formatted.blocks[1]).toMatchObject({
      type: "section",
      text: {
        text: expect.stringContaining("*Ableismi-indeksi*  `1 / 10`"),
      },
    });
    expect(formatted.blocks[2]).toMatchObject({
      type: "context",
      elements: [{ text: "Malli: gemma-4-26b-a4b-it | Analyysin pyysi <@U123456>" }],
    });
  });
});
