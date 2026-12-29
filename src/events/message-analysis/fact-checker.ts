import { z } from "zod";
import { extractChatCompletionContent, parseAiJsonOutput } from "../../lib/ai";
import type { WikipediaArticle } from "./wikipedia";

const FACT_CHECK_MODEL = "@cf/google/gemma-4-26b-a4b-it" as const satisfies keyof AiModels;
const MAX_COMPLETION_TOKENS = 768;

export type FactCheckVerdict =
  "totta" | "osittain_totta" | "harhaanjohtava" | "epatotta" | "ei_vahvistettavissa";

interface FactCheckSource {
  readonly title: string;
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
  readonly articles: readonly WikipediaArticle[];
}

const factCheckResponseSchema = z.object({
  verdict: z.enum(["totta", "osittain_totta", "harhaanjohtava", "epatotta", "ei_vahvistettavissa"]),
  explanation: z.string().trim().min(1),
  usedUrls: z.array(z.string().trim().min(1)).max(3).default([]),
});

const FACT_CHECK_JSON_SCHEMA = {
  type: "object",
  properties: {
    verdict: {
      type: "string",
      enum: ["totta", "osittain_totta", "harhaanjohtava", "epatotta", "ei_vahvistettavissa"],
    },
    explanation: { type: "string" },
    usedUrls: {
      type: "array",
      items: { type: "string" },
      maxItems: 2,
    },
  },
  required: ["verdict", "explanation", "usedUrls"],
  additionalProperties: false,
} as const;

const SYSTEM_PROMPT = [
  "Olet tarkka ja puolueeton suomenkielinen faktantarkistaja.",
  "Arvioi annettu väite ensisijaisesti annettujen Wikipedia-lähteiden perusteella sekä yleisesti vahvistetun faktatiedon nojalla.",
  "Valitse tarkka tuomio (verdict):",
  "- totta: väite pitää olennaisilta osin paikkansa.",
  "- osittain_totta: väitteessä on totuuspohjaa, mutta se on puutteellinen tai epätarkka.",
  "- harhaanjohtava: väite vääristelee kontekstia tai antaa virheellisen kokonaiskuvan.",
  "- epatotta: väite on selvästi virheellinen.",
  "- ei_vahvistettavissa: saatavilla oleva tieto ei riitä luotettavaan vahvistamiseen (älä arvaa tuoreita uutistapahtumia, jos lähteet eivät vahvista niitä).",
  "Säännöt:",
  "- Kirjoita explanation-kenttään 1-2 tiivistä, neutraalia, asiallista suomenkielistä lausetta ilman huutomerkkejä tai emojeja.",
  "- Lisää usedUrls-listaan VAIN sellaisia URL-osoitteita, jotka annettiin <wikipedia>-osiossa ja joita oikeasti hyödynsit. Älä koskaan keksi URL-osoitteita.",
  "- Palauta VAIN kelvollinen JSON-objekti annetun skeeman mukaisesti.",
].join("\n");

export class FactChecker {
  public static readonly MODEL = FACT_CHECK_MODEL;

  public async verify(ai: Ai, input: FactCheckInput): Promise<FactCheckResult> {
    const userPrompt = this.buildUserPrompt(input.claim, input.articles);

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

    return this.parseAndSanitize(content, input.claim, input.articles);
  }

  private buildUserPrompt(claim: string, articles: readonly WikipediaArticle[]): string {
    const lines = [`Väite:\n<vaite>${claim}</vaite>`];

    if (articles.length > 0) {
      lines.push("\n<wikipedia>");
      for (const article of articles) {
        lines.push(`- ${article.title} (${article.url}): ${article.extract}`);
      }
      lines.push("</wikipedia>");
    } else {
      lines.push("\nWikipedia-lähteitä ei löytynyt tälle haulle.");
    }

    return lines.join("\n");
  }

  private parseAndSanitize(
    rawContent: string,
    claim: string,
    articles: readonly WikipediaArticle[],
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

    const articleByUrl = new Map(articles.map((article) => [article.url, article]));
    const verifiedSources: FactCheckSource[] = [];
    const seenUrls = new Set<string>();

    for (const url of parsed.usedUrls) {
      const matched = articleByUrl.get(url);
      if (matched && !seenUrls.has(matched.url)) {
        seenUrls.add(matched.url);
        verifiedSources.push({ title: matched.title, url: matched.url });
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
