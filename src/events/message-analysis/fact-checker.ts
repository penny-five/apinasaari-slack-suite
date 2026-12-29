import { z } from "zod";
import { extractChatCompletionContent, parseAiJsonOutput } from "../../lib/ai";
import type { EvidenceItem } from "./evidence-types";

const FACT_CHECK_MODEL = "@cf/google/gemma-4-26b-a4b-it" as const satisfies keyof AiModels;
const MAX_COMPLETION_TOKENS = 768;

export type FactCheckVerdict =
  | "totta"
  | "enimmakseen_totta"
  | "sekoitus"
  | "enimmakseen_epatotta"
  | "epatotta"
  | "harhaanjohtava"
  | "ei_vahvistettavissa";

interface FactCheckSource {
  readonly title: string;
  readonly sourceLabel: string;
  readonly url: string;
}

export interface FactCheckResult {
  readonly verdict: FactCheckVerdict;
  readonly claim: string;
  readonly explanation: string;
  readonly sources: readonly FactCheckSource[];
}

interface FactCheckInput {
  readonly claim: string;
  readonly evidence: readonly EvidenceItem[];
  readonly contextLines?: readonly string[];
}

const VERDICT_VALUES = [
  "totta",
  "enimmakseen_totta",
  "sekoitus",
  "enimmakseen_epatotta",
  "epatotta",
  "harhaanjohtava",
  "ei_vahvistettavissa",
] as const;

const factCheckResponseSchema = z.object({
  verdict: z.enum(VERDICT_VALUES),
  explanation: z.string().trim().min(1),
  usedUrls: z.array(z.string().trim().min(1)).max(4).default([]),
});

const FACT_CHECK_JSON_SCHEMA = {
  type: "object",
  properties: {
    verdict: {
      type: "string",
      enum: VERDICT_VALUES,
    },
    explanation: { type: "string" },
    usedUrls: {
      type: "array",
      items: { type: "string" },
      maxItems: 3,
    },
  },
  required: ["verdict", "explanation", "usedUrls"],
  additionalProperties: false,
} as const;

const SYSTEM_PROMPT = [
  "Olet tarkka, puolueeton ja Snopes-tyylinen suomenkielinen faktantarkistaja.",
  "Arvioi annettu väite hyödyntäen sekä omaa laajaa yleissivistystäsi ja koulutustietoasi (historia, politiikka, maantiede, tiede, talous, yhteiskunta) että annettuja lähteitä (<lahteet>: Wikipedia, Wikidata, CrossRef).",
  "Valitse tarkka tuomio (verdict):",
  "- totta: väite pitää olennaisilta osin paikkansa.",
  "- enimmakseen_totta: väite on pääosin oikein, mutta kaipaa pientä tarkennusta.",
  "- sekoitus: väitteessä on sekä oikeita että virheellisiä osia.",
  "- enimmakseen_epatotta: väitteessä on vain pieni totuuden siemen, mutta pääväite on väärin.",
  "- epatotta: väite on selvästi virheellinen.",
  "- harhaanjohtava: yksittäinen fakta voi olla oikein, mutta konteksti, yleistys tai johtopäätös vääristelee totuutta.",
  "- ei_vahvistettavissa: käytä tätä VAIN jos väite koskee aidosti tuntematonta yksityisasiaa tai aivan tuoretta uutistapahtumaa, josta sinulla ei ole luotettavaa tietoa. Jos tunnet aiheen yleisesti (esim. historia, politiikka, maantiede, tiede, tilastot), anna selkeä tuomio ja perustele se rohkeasti omalla tiedollasi.",
  "Säännöt:",
  "- Kirjoita explanation-kenttään 2-4 asiallista, konkreettista ja perusteellista suomenkielistä lausetta, jotka argumentoivat tuomion selkeästi todellisilla faktoilla (esim. etäisyydet, vuosiluvut, mittakaavat, mekanismit tai historiallinen konteksti) ilman ympäripyöreää täytetekstiä, huutomerkkejä tai emojeja.",
  "- ÄLÄ KOSKAAN viittaa explanation-tekstissä 'annettuihin lähteisiin', 'hakutuloksiin', 'lähteiden puuttumiseen' tai siihen mitä lähteet eivät sisällä. Kirjoita arvio suoraan ja itsenäisenä faktantarkistuksena.",
  "- Lisää usedUrls-listaan VAIN sellaisia URL-osoitteita, jotka annettiin <lahteet>-osiossa ja jotka oikeasti tukevat arviota. Jos mikään lähde ei suoraan tue arviota, jätä usedUrls tyhjäksi. Älä koskaan keksi URL-osoitteita.",
  "- Palauta VAIN kelvollinen JSON-objekti annetun skeeman mukaisesti.",
].join("\n");

export class FactChecker {
  public static readonly MODEL = FACT_CHECK_MODEL;

  public async verify(ai: Ai, input: FactCheckInput): Promise<FactCheckResult> {
    const userPrompt = this.buildUserPrompt(input);

    const rawResult = await ai.run(FactChecker.MODEL, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "fact_check_result",
          strict: true,
          schema: FACT_CHECK_JSON_SCHEMA,
        },
      },
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      temperature: 0.2,
      chat_template_kwargs: {
        enable_thinking: false,
      },
    });

    const content = extractChatCompletionContent(
      rawResult,
      "Workers AI returned an empty fact-check response",
    );

    return this.parseAndSanitize(content, input.claim, input.evidence);
  }

  private buildUserPrompt(input: FactCheckInput): string {
    const lines = [`Väite:\n<vaite>${input.claim}</vaite>`];

    if (input.contextLines && input.contextLines.length > 0) {
      lines.push(
        `\nKeskustelukonteksti:\n<konteksti>\n${input.contextLines.join("\n")}\n</konteksti>`,
      );
    }

    if (input.evidence.length > 0) {
      lines.push("\n<lahteet>");
      for (const item of input.evidence) {
        lines.push(`- [${item.sourceLabel}] ${item.title} (${item.url}): ${item.snippet}`);
      }
      lines.push("</lahteet>");
    } else {
      lines.push("\nUlkoisia lähteitä ei löytynyt tälle haulle.");
    }

    return lines.join("\n");
  }

  private parseAndSanitize(
    rawContent: string,
    claim: string,
    evidence: readonly EvidenceItem[],
  ): FactCheckResult {
    const jsonValue = parseAiJsonOutput(
      rawContent,
      "Workers AI returned non-JSON fact-check output",
    );

    const parsed = factCheckResponseSchema.parse(jsonValue);
    const cleanedExplanation = parsed.explanation.replace(/\s+/g, " ").replace(/!+/g, ".").trim();
    if (cleanedExplanation.length === 0) {
      throw new Error("Workers AI returned an empty fact-check explanation");
    }

    const evidenceByUrl = new Map(evidence.map((item) => [item.url, item]));
    const verifiedSources: FactCheckSource[] = [];
    const seenUrls = new Set<string>();

    for (const url of parsed.usedUrls) {
      const matched = evidenceByUrl.get(url);
      if (matched && !seenUrls.has(matched.url)) {
        seenUrls.add(matched.url);
        verifiedSources.push({
          title: matched.title,
          sourceLabel: matched.sourceLabel,
          url: matched.url,
        });
      }
    }

    return {
      verdict: parsed.verdict,
      claim,
      explanation: cleanedExplanation,
      sources: verifiedSources,
    };
  }
}
