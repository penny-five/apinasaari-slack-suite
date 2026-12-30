import { describe, expect, it } from "vitest";
import { MessageAnalysisFormatter } from "./formatter";

describe("MessageAnalysisFormatter", () => {
  it("formats explicit verdict heading without emojis, multi-source links, category pills, and permalink footer", () => {
    const formatter = new MessageAnalysisFormatter();
    const formatted = formatter.format({
      categories: ["disinformation", "ragebait"],
      factCheck: {
        verdict: "harhaanjohtava",
        claim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
        isImplicit: false,
        explanation: "Suomi liittyi Euroopan unioniin vuonna 1995.",
        sources: [
          { title: "Suomi", sourceLabel: "Wikipedia", url: "https://fi.wikipedia.org/wiki/Suomi" },
          { title: "Suomi", sourceLabel: "Wikidata", url: "https://www.wikidata.org/wiki/Q33" },
        ],
      },
      requestedByUserId: "U123456",
      originalPermalink: "https://apinasaari.slack.com/archives/C1/p1700000000",
    });

    expect(formatted.text).toContain("Faktantarkistus — Harhaanjohtava (Väite:");
    expect(formatted.text).toContain("Luokittelu: Disinformaatio, Provokaatio");
    expect(formatted.text).not.toContain("!");

    expect(formatted.blocks).toHaveLength(4);
    expect(formatted.blocks[0]).toMatchObject({
      type: "section",
      text: {
        text: expect.stringContaining("*Faktantarkistus — Harhaanjohtava*"),
      },
    });
    expect(formatted.blocks[0]).toMatchObject({
      type: "section",
      text: {
        text: expect.stringContaining("> *Väite:* Suomi liittyi Euroopan unioniin vuonna 1998."),
      },
    });
    expect(JSON.stringify(formatted.blocks[0])).not.toContain(":warning:");
    expect(formatted.blocks[0]).toMatchObject({
      type: "section",
      text: {
        text: expect.stringContaining("<https://www.wikidata.org/wiki/Q33|Suomi (Wikidata)>"),
      },
    });
    expect(formatted.blocks[1]).toEqual({ type: "divider" });
    expect(formatted.blocks[2]).toMatchObject({
      type: "section",
      text: { text: "*Luokittelu:* `Disinformaatio` · `Provokaatio`" },
    });
    expect(formatted.blocks[3]).toMatchObject({
      type: "context",
      elements: [
        {
          text: "<https://apinasaari.slack.com/archives/C1/p1700000000|Alkuperäinen viesti> · Pyytäjä: <@U123456>",
        },
      ],
    });
  });

  it("labels implicit claims explicitly with Väite (implisiittinen):", () => {
    const formatter = new MessageAnalysisFormatter();
    const formatted = formatter.format({
      categories: ["satire", "cynicism"],
      factCheck: {
        verdict: "sekoitus",
        claim: "Iltapäivälehdet käyttävät laajasti klikkiotsikoita.",
        isImplicit: true,
        explanation:
          "Klikkiotsikointia esiintyy verkkomediassa laajasti, mutta käytännöt vaihtelevat.",
        sources: [],
      },
      requestedByUserId: "U777",
      originalPermalink: null,
    });

    expect(formatted.text).toContain("Väite (implisiittinen):");
    expect(formatted.blocks[0]).toMatchObject({
      type: "section",
      text: {
        text: expect.stringContaining(
          "> *Väite (implisiittinen):* Iltapäivälehdet käyttävät laajasti klikkiotsikoita.",
        ),
      },
    });
  });

  it("formats empty fallback cleanly when neither categories nor fact-check apply", () => {
    const formatter = new MessageAnalysisFormatter();
    const formatted = formatter.format({
      categories: [],
      factCheck: null,
      requestedByUserId: "U999",
      originalPermalink: null,
    });

    expect(formatted.text).toBe("Ei erityisiä luokituksia tai tarkistettavia faktaväitteitä.");
    expect(formatted.blocks).toHaveLength(2);
    expect(formatted.blocks[1]).toMatchObject({
      type: "context",
      elements: [{ text: "Pyytäjä: <@U999>" }],
    });
  });
});
