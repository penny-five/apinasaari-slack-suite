import { z } from "zod";
import type { ChatToolCall } from "../../lib/ai";
import type { EvidenceClientOptions } from "./base-evidence-client";
import { CrossRefClient } from "./crossref";
import type { EvidenceItem } from "./evidence-types";
import { WikidataClient } from "./wikidata";
import { WikipediaClient } from "./wikipedia";

const MAX_TOOL_CALLS = 8;

const searchWikipediaArgsSchema = z.object({
  query: z.string().trim().min(1),
  language: z.enum(["fi", "en"]).default("fi"),
});

const readWikipediaArgsSchema = z.object({
  title: z.string().trim().min(1),
  language: z.enum(["fi", "en"]).default("fi"),
  searchTerm: z.string().trim().min(1).optional(),
});

const simpleQueryArgsSchema = z.object({
  query: z.string().trim().min(1),
});

interface OpenAiToolDefinition {
  readonly type: "function";
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Record<string, unknown>;
  };
}

const TOOL_DEFINITIONS: readonly OpenAiToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_wikipedia",
      description:
        "Hae Wikipedia-artikkeleita hakulausekkeella. Palauttaa artikkelien otsikot ja hakukatkelmat.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Hakusanat (suomeksi tai englanniksi)." },
          language: {
            type: "string",
            enum: ["fi", "en"],
            description: "Wikipedian kieliversio (oletus fi).",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_wikipedia_article",
      description:
        "Lue tietyn Wikipedia-artikkelin johdanto tai hakutermin ympäriltä poimittu jakso. Käytä searchTerm-parametria, kun etsit tiettyä yksityiskohtaa pitkästä artikkelista (esim. 'historia', 'väkiluku', 'määritelmä', 'lainsäädäntö').",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Wikipedia-artikkelin otsikko." },
          language: {
            type: "string",
            enum: ["fi", "en"],
            description: "Wikipedian kieliversio (oletus fi).",
          },
          searchTerm: {
            type: "string",
            description: "Valinnainen avainsana, jonka ympäriltä kohta artikkelista poimitaan.",
          },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_wikidata",
      description:
        "Hae Wikidatasta tiiviit entiteettikuvaukset henkilöistä, organisaatioista tai käsitteistä.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Entiteetin nimi tai hakusana." },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_crossref",
      description:
        "Hae vertaisarvioituja tieteellisiä julkaisuja CrossRef-tietokannasta (lääketiede, terveys, yhteiskunta- ja mediatutkimus, luonnontieteet).",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Englanninkielinen tai tieteellinen hakulauseke." },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
];

export class EvidenceToolkit {
  public static readonly MAX_TOOL_CALLS = MAX_TOOL_CALLS;

  private readonly wikipedia: WikipediaClient;
  private readonly wikidata: WikidataClient;
  private readonly crossref: CrossRefClient;
  private readonly verifiedEvidenceByUrl: Map<string, EvidenceItem>;
  private toolCallCount: number;

  public constructor(options: EvidenceClientOptions) {
    this.wikipedia = new WikipediaClient(options);
    this.wikidata = new WikidataClient(options);
    this.crossref = new CrossRefClient(options);
    this.verifiedEvidenceByUrl = new Map<string, EvidenceItem>();
    this.toolCallCount = 0;
  }

  public getToolDefinitions(): readonly OpenAiToolDefinition[] {
    return TOOL_DEFINITIONS;
  }

  public getToolCallCount(): number {
    return this.toolCallCount;
  }

  public getVerifiedEvidence(url: string): EvidenceItem | undefined {
    return this.verifiedEvidenceByUrl.get(url);
  }

  public async executeToolCall(call: ChatToolCall): Promise<string> {
    if (this.toolCallCount >= MAX_TOOL_CALLS) {
      return JSON.stringify({
        error: "Työkaluhakujen enimmäismäärä täyttyi. Siirry suoraan lopulliseen arvioon.",
      });
    }
    this.toolCallCount += 1;

    const rawArgs = this.parseJsonArguments(call.argumentsJson);
    if (rawArgs === null) {
      return JSON.stringify({ error: "Virheelliset JSON-argumentit työkalukutsussa." });
    }

    return this.dispatchTool(call.name, rawArgs);
  }

  private async dispatchTool(name: string, rawArgs: unknown): Promise<string> {
    if (name === "search_wikipedia") {
      return this.runSearchWikipedia(rawArgs);
    }
    if (name === "read_wikipedia_article") {
      return this.runReadWikipediaArticle(rawArgs);
    }
    if (name === "search_wikidata") {
      return this.runSearchWikidata(rawArgs);
    }
    if (name === "search_crossref") {
      return this.runSearchCrossRef(rawArgs);
    }
    return JSON.stringify({ error: `Tuntematon työkalu: ${name}` });
  }

  private async runSearchWikipedia(rawArgs: unknown): Promise<string> {
    const parsed = searchWikipediaArgsSchema.safeParse(rawArgs);
    if (!parsed.success) {
      return JSON.stringify({ error: "Virheelliset search_wikipedia-parametrit." });
    }

    const hits = await this.wikipedia.search(parsed.data.query, parsed.data.language);
    return JSON.stringify({ hits });
  }

  private async runReadWikipediaArticle(rawArgs: unknown): Promise<string> {
    const parsed = readWikipediaArgsSchema.safeParse(rawArgs);
    if (!parsed.success) {
      return JSON.stringify({ error: "Virheelliset read_wikipedia_article-parametrit." });
    }

    const item = await this.wikipedia.readArticle({
      title: parsed.data.title,
      language: parsed.data.language,
      ...(parsed.data.searchTerm !== undefined ? { searchTerm: parsed.data.searchTerm } : {}),
    });
    if (item === null) {
      return JSON.stringify({ article: null });
    }

    this.verifiedEvidenceByUrl.set(item.url, item);
    return JSON.stringify({
      article: {
        title: item.title,
        sourceLabel: item.sourceLabel,
        url: item.url,
        excerpt: item.snippet,
      },
    });
  }

  private async runSearchWikidata(rawArgs: unknown): Promise<string> {
    const parsed = simpleQueryArgsSchema.safeParse(rawArgs);
    if (!parsed.success) {
      return JSON.stringify({ error: "Virheelliset search_wikidata-parametrit." });
    }

    const items = await this.wikidata.lookup([parsed.data.query]);
    for (const item of items) {
      this.verifiedEvidenceByUrl.set(item.url, item);
    }
    return JSON.stringify({ items });
  }

  private async runSearchCrossRef(rawArgs: unknown): Promise<string> {
    const parsed = simpleQueryArgsSchema.safeParse(rawArgs);
    if (!parsed.success) {
      return JSON.stringify({ error: "Virheelliset search_crossref-parametrit." });
    }

    const items = await this.crossref.lookup([parsed.data.query]);
    for (const item of items) {
      this.verifiedEvidenceByUrl.set(item.url, item);
    }
    return JSON.stringify({ items });
  }

  private parseJsonArguments(rawJson: string): unknown | null {
    try {
      return JSON.parse(rawJson);
    } catch {
      return null;
    }
  }
}
