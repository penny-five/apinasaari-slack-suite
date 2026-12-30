import { z } from "zod";
import {
  type ChatToolCall,
  extractChatCompletionContent,
  extractChatCompletionTurn,
  parseAiJsonOutput,
} from "../../lib/ai";
import type { EvidenceToolkit } from "./evidence-toolkit";
import {
  ANALYSIS_MODEL,
  type AnalyzedSubClaim,
  type FactCheckResult,
  type FactCheckSource,
  VERDICT_VALUES,
} from "./models";

const MAX_RESEARCH_ROUNDS = 3;
const RESEARCH_DEADLINE_MS = 16_000;
const RESEARCH_MAX_TOKENS = 1536;
const SYNTHESIS_MAX_TOKENS = 2048;
const MAX_VERIFIED_SOURCES = 3;

interface FactCheckVerifyInput {
  readonly summaryClaim: string;
  readonly isImplicit: boolean;
  readonly subClaims: readonly AnalyzedSubClaim[];
  readonly contextLines?: readonly string[];
  readonly toolkit: EvidenceToolkit;
}

interface FactCheckRunOutcome {
  readonly result: FactCheckResult;
  readonly researchRounds: number;
  readonly toolCallsUsed: number;
}

const factCheckResponseSchema = z.object({
  verdict: z.enum(VERDICT_VALUES),
  explanation: z.string().trim().min(1),
  usedUrls: z.array(z.string().trim().min(1)).max(5).default([]),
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
      maxItems: MAX_VERIFIED_SOURCES,
    },
  },
  required: ["verdict", "explanation", "usedUrls"],
  additionalProperties: false,
} as const;

const RESEARCH_SYSTEM_PROMPT = [
  "Olet kylmän analyyttinen, puolueeton suomenkielinen faktantarkistaja ja tiedonhakija.",
  "Tehtäväsi on tutkia annettu kokonaisväite ja kaikki sen osaväitteet yhtenäisenä kokonaisuutena käyttäen käytettävissä olevia työkaluja (Wikipedia, Wikidata, CrossRef).",
  "Ohjeet tiedonhakuun:",
  "- Älä koskaan hylkää, väistele tai moralisoi väitettä siksi, että alkuperäinen ilmaus olisi loukkaava, puhekielinen, sarkastinen tai kärjistetty. Tutki sen sijaan taustalla olevat tosiasiaväittämät ja määritelmät objektiivisesti.",
  "- Jos osaväitteessä on puhekielinen tai asteittainen käsite (esim. 'köyhä' -> tilastolliset tulorajat, 'klikkiotsikointi' -> mediatutkimus ja journalistiset määritelmät), hae tarvittaessa sekä käsitteen vakiintunut määritelmä että kohdetta koskevat julkiset tosiasiat.",
  "- Voit kutsua useita työkaluja samanaikaisesti. Käytä read_wikipedia_article-työkalua searchTerm-parametrilla, kun etsit yksittäistä faktaa pitkästä artikkelista (esim. 'historia', 'määritelmä', 'lainsäädäntö').",
  "- Kun sinulla on riittävästi tietoa kaikkien osaväitteiden arviointiin (tai työkaluhaut eivät enää tuo uutta olennaista tietoa), lopeta työkalujen kutsuminen ja tiivistä keskeiset havaintosi lyhyesti.",
].join("\n");

const SYNTHESIS_PROMPT = [
  "Laadi nyt lopullinen, yhtenäinen faktantarkistusarvio kaikista osaväitteistä yhtenä kokonaisuutena JSON-muodossa.",
  "Valitse kokonaisuutta parhaiten kuvaava tuomio (verdict):",
  "- totta: kokonaisväite pitää olennaisilta osin paikkansa.",
  "- enimmakseen_totta: kokonaisväite on pääosin oikein, mutta kaipaa pientä tarkennusta.",
  "- sekoitus: väitteessä on sekä selvästi paikkansapitäviä että virheellisiä tai todentamattomia osia.",
  "- enimmakseen_epatotta: kokonaisväite on pääosin väärin tai perusteeton (esim. yhdistelmäväitteessä toinen osa on kumottu ja toinen todentamaton).",
  "- epatotta: kokonaisväite on selvästi virheellinen tai vailla luotettavaa näyttöä.",
  "- harhaanjohtava: yksittäinen fakta voi olla oikein, mutta yleistys, konteksti tai johtopäätös vääristelee totuutta.",
  "- ei_vahvistettavissa: käytä tätä, kun olennaista empiiristä tietoa (esim. henkilökohtaista mittaustietoa tai dokumentoimatonta yksityisasiaa) ei ole julkisesti saatavilla eikä väitettä voida vahvistaa tai kumota.",
  "Säännöt explanation- ja usedUrls-kentille:",
  "- Käsittele KAIKKI osaväitteet samassa yhtenäisessä, sujuvassa arviossa (2-5 napakkaa, konkreettista suomenkielistä lausetta).",
  "- ÄLÄ KOSKAAN moralisoi, moiti sävyä tai luennoi haukkumasanoista tai loukkaavuudesta (sävy raportoidaan erikseen Luokittelu-osiossa).",
  "- Jos arvioit puhekielistä tai arvottavaa käsitettä, määrittele ensin lyhyesti mihin mitattavaan tai vakiintuneeseen kriteeriin arvio nojaa (esim. tilastolliset raja-arvot, lääketieteelliset luokitukset tai lainsäädäntö ja tutkimustieto), ja arvioi sitten näyttö rehellisesti.",
  "- Älä koskaan keksi epäloogisia kieltäytymisperusteluja — jos jotakin tarkkaa mittaustietoa tai yksityiskohtaa ei ole julkisesti dokumentoitu, totea se selkeästi ja arkisesti.",
  "- Älä koskaan viittaa arviotekstissä 'työkaluihin', 'hakutuloksiin', 'annettuihin lähteisiin' tai 'lähteiden puuttumiseen'.",
  "- Lisää usedUrls-listaan VAIN ne työkalujen palauttamat URL-osoitteet, joiden luettu sisältö nimenomaisesti tukee tai kumoaa arviossa mainitun konkreettisen faktan. Älä koskaan liitä yleistä henkilö- tai aihelinkkiä pelkän nimen perusteella, jos se ei tue itse argumenttia. Älä koskaan keksi URL-osoitteita.",
  "- Kirjoita ilman huutomerkkejä tai emojeja. Palauta VAIN skeeman mukainen JSON.",
].join("\n");

export class FactChecker {
  public static readonly MODEL = ANALYSIS_MODEL;

  public async verify(ai: Ai, input: FactCheckVerifyInput): Promise<FactCheckRunOutcome> {
    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: RESEARCH_SYSTEM_PROMPT },
      { role: "user", content: this.buildResearchPrompt(input) },
    ];

    const researchRounds = await this.runResearchLoop(ai, messages, input.toolkit);
    const result = await this.synthesizeVerdict(ai, messages, input);

    return {
      result,
      researchRounds,
      toolCallsUsed: input.toolkit.getToolCallCount(),
    };
  }

  private async runResearchLoop(
    ai: Ai,
    messages: ChatCompletionMessageParam[],
    toolkit: EvidenceToolkit,
  ): Promise<number> {
    const startedAt = Date.now();
    const tools = [...toolkit.getToolDefinitions()];
    let rounds = 0;

    for (let round = 0; round < MAX_RESEARCH_ROUNDS; round += 1) {
      if (Date.now() - startedAt >= RESEARCH_DEADLINE_MS) {
        break;
      }

      const rawResult = await ai.run(FactChecker.MODEL, {
        messages,
        tools,
        tool_choice: "auto",
        reasoning_effort: "low",
        max_completion_tokens: RESEARCH_MAX_TOKENS,
        temperature: 0.1,
      });

      const turn = extractChatCompletionTurn(rawResult);
      if (turn.toolCalls.length === 0) {
        if (turn.content !== null && turn.content.trim().length > 0) {
          messages.push({ role: "assistant", content: turn.content });
        }
        break;
      }

      rounds += 1;
      await this.executeToolTurn(messages, toolkit, turn.content, turn.toolCalls);
    }

    return rounds;
  }

  private async executeToolTurn(
    messages: ChatCompletionMessageParam[],
    toolkit: EvidenceToolkit,
    content: string | null,
    toolCalls: readonly ChatToolCall[],
  ): Promise<void> {
    messages.push({
      role: "assistant",
      content,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: "function" as const,
        function: {
          name: call.name,
          arguments: call.argumentsJson,
        },
      })),
    });

    const outputs = await Promise.all(toolCalls.map((call) => toolkit.executeToolCall(call)));
    for (let index = 0; index < toolCalls.length; index += 1) {
      const call = toolCalls[index];
      const output = outputs[index];
      if (call !== undefined && output !== undefined) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: output,
        });
      }
    }
  }

  private async synthesizeVerdict(
    ai: Ai,
    researchMessages: readonly ChatCompletionMessageParam[],
    input: FactCheckVerifyInput,
  ): Promise<FactCheckResult> {
    const synthesisMessages: ChatCompletionMessageParam[] = [
      ...researchMessages,
      { role: "user", content: SYNTHESIS_PROMPT },
    ];

    const rawResult = await ai.run(FactChecker.MODEL, {
      messages: synthesisMessages,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "fact_check_result",
          strict: true,
          schema: FACT_CHECK_JSON_SCHEMA,
        },
      },
      reasoning_effort: "medium",
      max_completion_tokens: SYNTHESIS_MAX_TOKENS,
      temperature: 0.2,
    });

    const content = extractChatCompletionContent(
      rawResult,
      "Workers AI returned an empty fact-check synthesis response",
    );

    return this.parseAndSanitize(content, input);
  }

  private buildResearchPrompt(input: FactCheckVerifyInput): string {
    const claimTypeLabel = input.isImplicit ? "implisiittinen" : "eksplisiittinen";
    const lines = [
      `Kokonaisväite (${claimTypeLabel}):\n<kokonaisvaite>${input.summaryClaim}</kokonaisvaite>`,
      "\nTutkittavat osaväitteet ja määritelmäohjeet:\n<osavaitteet>",
    ];

    for (let index = 0; index < input.subClaims.length; index += 1) {
      const sub = input.subClaims[index];
      if (!sub) {
        continue;
      }
      const opNote =
        sub.operationalization !== null ? ` | Määritelmä/kriteeri: ${sub.operationalization}` : "";
      lines.push(`${index + 1}. [${sub.kind}] ${sub.proposition}${opNote}`);
    }
    lines.push("</osavaitteet>");

    if (input.contextLines && input.contextLines.length > 0) {
      lines.push(
        `\nKeskustelukonteksti:\n<konteksti>\n${input.contextLines.join("\n")}\n</konteksti>`,
      );
    }

    return lines.join("\n");
  }

  private parseAndSanitize(rawContent: string, input: FactCheckVerifyInput): FactCheckResult {
    const jsonValue = parseAiJsonOutput(
      rawContent,
      "Workers AI returned non-JSON fact-check output",
    );
    const parsed = factCheckResponseSchema.parse(jsonValue);
    const cleanedExplanation = parsed.explanation.replace(/\s+/g, " ").replace(/!+/g, ".").trim();
    if (cleanedExplanation.length === 0) {
      throw new Error("Workers AI returned an empty fact-check explanation");
    }

    const verifiedSources: FactCheckSource[] = [];
    const seenUrls = new Set<string>();
    for (const url of parsed.usedUrls) {
      const matched = input.toolkit.getVerifiedEvidence(url);
      if (matched && !seenUrls.has(matched.url) && verifiedSources.length < MAX_VERIFIED_SOURCES) {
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
      claim: input.summaryClaim,
      isImplicit: input.isImplicit,
      explanation: cleanedExplanation,
      sources: verifiedSources,
    };
  }
}
