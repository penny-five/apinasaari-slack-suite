import { describe, expect, it } from "vitest";
import { PollInputParser } from "./parser";

describe("PollInputParser", () => {
  const parser = new PollInputParser();

  it("parses quoted question and options", () => {
    const result = parser.parse('"Mitä pelataan?" "CS2" "Helldivers 2" "Factorio"');
    expect(result).toEqual({
      ok: true,
      data: {
        question: "Mitä pelataan?",
        options: ["CS2", "Helldivers 2", "Factorio"],
        allowMultiple: false,
        isAnonymous: false,
      },
    });
  });

  it("supports typographic quotes and optional flags in Finnish or English", () => {
    const result = parser.parse("“Lounaspaikka?” “Pizza” “Sushi” --monivalinta --anonyymi");
    expect(result).toEqual({
      ok: true,
      data: {
        question: "Lounaspaikka?",
        options: ["Pizza", "Sushi"],
        allowMultiple: true,
        isAnonymous: true,
      },
    });
  });

  it("supports pipe-separated syntax with leading flags", () => {
    const result = parser.parse("--multi --anon Päivä? | Perjantai | Lauantai");
    expect(result).toEqual({
      ok: true,
      data: {
        question: "Päivä?",
        options: ["Perjantai", "Lauantai"],
        allowMultiple: true,
        isAnonymous: true,
      },
    });
  });

  it("rejects empty input, too few options, too many options, and unclosed quotes", () => {
    expect(parser.parse("").ok).toBe(false);
    expect(parser.parse('"Pelkkä kysymys" "Yksi"').ok).toBe(false);
    expect(parser.parse('"Kysymys" "A" "B').ok).toBe(false);

    const elevenOptions = Array.from({ length: 11 }, (_unused, index) => `"V${index + 1}"`).join(
      " ",
    );
    const tooMany = parser.parse(`"Liikaa?" ${elevenOptions}`);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) {
      expect(tooMany.errorMessage).toContain("enintään 10");
    }
  });
});
