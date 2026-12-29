import { z } from "zod";
import { formatErrorMessage } from "../../lib/error";
import type { AppLogger } from "../../lib/logger";

const WIKIPEDIA_USER_AGENT = "apinasaari-slack-suite/0.1 (Slack bot fact-check helper)";
const WIKIPEDIA_TIMEOUT_MS = 4000;
const MAX_ARTICLES = 3;
const MAX_SEARCH_RESULTS_PER_QUERY = 2;
const EXTRACT_CHAR_LIMIT = 600;

export interface WikipediaArticle {
  readonly title: string;
  readonly extract: string;
  readonly url: string;
  readonly language: "fi" | "en";
}

interface WikipediaClientOptions {
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
}

const searchResponseSchema = z.object({
  query: z
    .object({
      search: z
        .array(
          z.object({
            pageid: z.number().int().positive(),
            title: z.string().min(1),
          }),
        )
        .default([]),
    })
    .optional(),
});

const extractResponseSchema = z.object({
  query: z
    .object({
      pages: z
        .record(
          z.string(),
          z.object({
            pageid: z.number().int().positive().optional(),
            title: z.string().min(1).optional(),
            extract: z.string().optional(),
            fullurl: z.url().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export class WikipediaClient {
  private readonly fetchFn: typeof fetch;
  private readonly logger: AppLogger;

  public constructor(options: WikipediaClientOptions) {
    this.fetchFn = options.fetchFn;
    this.logger = options.logger;
  }

  public async lookup(queries: readonly string[]): Promise<readonly WikipediaArticle[]> {
    const cleanQueries = queries
      .map((query) => query.trim())
      .filter((query) => query.length > 0)
      .slice(0, 2);
    if (cleanQueries.length === 0) {
      return [];
    }

    try {
      const fiArticles = await this.lookupLanguage("fi", cleanQueries);
      if (fiArticles.length > 0) {
        return fiArticles;
      }
      return await this.lookupLanguage("en", cleanQueries);
    } catch (error) {
      this.logger.warn(
        { errorMessage: formatErrorMessage(error), queries: cleanQueries },
        "message_analysis.wikipedia_lookup_failed",
      );
      return [];
    }
  }

  private async lookupLanguage(
    language: "fi" | "en",
    queries: readonly string[],
  ): Promise<readonly WikipediaArticle[]> {
    const pageIds: number[] = [];
    const seenIds = new Set<number>();

    for (const query of queries) {
      if (pageIds.length >= MAX_ARTICLES) {
        break;
      }
      const matchedIds = await this.searchPageIds(language, query);
      for (const pageId of matchedIds) {
        if (!seenIds.has(pageId) && pageIds.length < MAX_ARTICLES) {
          seenIds.add(pageId);
          pageIds.push(pageId);
        }
      }
    }

    if (pageIds.length === 0) {
      return [];
    }

    return this.fetchExtracts(language, pageIds);
  }

  private async searchPageIds(language: "fi" | "en", query: string): Promise<number[]> {
    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: query,
      srlimit: String(MAX_SEARCH_RESULTS_PER_QUERY),
      format: "json",
    });

    const data = await this.fetchJson(
      `https://${language}.wikipedia.org/w/api.php?${params.toString()}`,
    );
    const parsed = searchResponseSchema.parse(data);
    return (parsed.query?.search ?? []).map((item) => item.pageid);
  }

  private async fetchExtracts(
    language: "fi" | "en",
    pageIds: readonly number[],
  ): Promise<readonly WikipediaArticle[]> {
    const params = new URLSearchParams({
      action: "query",
      prop: "extracts|info",
      exintro: "1",
      explaintext: "1",
      exchars: String(EXTRACT_CHAR_LIMIT),
      inprop: "url",
      pageids: pageIds.join("|"),
      format: "json",
    });

    const data = await this.fetchJson(
      `https://${language}.wikipedia.org/w/api.php?${params.toString()}`,
    );
    const parsed = extractResponseSchema.parse(data);
    const pages = parsed.query?.pages;
    if (!pages) {
      return [];
    }

    const articles: WikipediaArticle[] = [];
    for (const page of Object.values(pages)) {
      const extract = page.extract?.replace(/\s+/g, " ").trim();
      if (!page.title || !page.fullurl || !extract || extract.length === 0) {
        continue;
      }
      articles.push({
        title: page.title,
        extract,
        url: page.fullurl,
        language,
      });
    }

    return articles;
  }

  private async fetchJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), WIKIPEDIA_TIMEOUT_MS);

    try {
      const response = await this.fetchFn(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": WIKIPEDIA_USER_AGENT,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Wikipedia API HTTP ${response.status}`);
      }

      return await response.json();
    } finally {
      clearTimeout(timerId);
    }
  }
}
