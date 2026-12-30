import { z } from "zod";
import { formatErrorMessage } from "../../lib/error";
import { fetchJsonWithTimeout } from "../../lib/http";
import { BaseEvidenceClient } from "./base-evidence-client";
import type { EvidenceItem } from "./evidence-types";

const WIKIPEDIA_USER_AGENT = "apinasaari-slack-suite/0.1 (Slack bot fact-check helper)";
const WIKIPEDIA_TIMEOUT_MS = 4000;
const MAX_SEARCH_RESULTS = 5;
const INTRO_CHAR_LIMIT = 1800;
const FULL_EXTRACT_CHAR_LIMIT = 12_000;
const PASSAGE_WINDOW_CHARS = 1800;
const PASSAGE_LEAD_BEFORE_MATCH = 400;

type WikipediaLanguage = "fi" | "en";

interface WikipediaSearchHit {
  readonly title: string;
  readonly snippet: string;
  readonly language: WikipediaLanguage;
}

const searchResponseSchema = z.object({
  query: z
    .object({
      search: z
        .array(
          z.object({
            title: z.string().min(1),
            snippet: z.string().optional(),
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

export class WikipediaClient extends BaseEvidenceClient {
  public async search(
    query: string,
    language: WikipediaLanguage = "fi",
  ): Promise<readonly WikipediaSearchHit[]> {
    const cleanQuery = query.trim();
    if (cleanQuery.length === 0) {
      return [];
    }

    try {
      const params = new URLSearchParams({
        action: "query",
        list: "search",
        srsearch: cleanQuery,
        srlimit: String(MAX_SEARCH_RESULTS),
        srprop: "snippet",
        format: "json",
      });

      const data = await fetchJsonWithTimeout({
        fetchFn: this.fetchFn,
        url: `https://${language}.wikipedia.org/w/api.php?${params.toString()}`,
        timeoutMs: WIKIPEDIA_TIMEOUT_MS,
        userAgent: WIKIPEDIA_USER_AGENT,
        label: "Wikipedia API",
      });
      const parsed = searchResponseSchema.parse(data);
      const hits = parsed.query?.search ?? [];

      return hits.map((item) => {
        return {
          title: item.title,
          snippet: this.cleanSnippet(item.snippet),
          language,
        };
      });
    } catch (error) {
      this.logger.warn(
        { errorMessage: formatErrorMessage(error), query: cleanQuery, language },
        "message_analysis.wikipedia_search_failed",
      );
      return [];
    }
  }

  public async readArticle(params: {
    readonly title: string;
    readonly language?: WikipediaLanguage;
    readonly searchTerm?: string;
  }): Promise<EvidenceItem | null> {
    const cleanTitle = params.title.trim();
    if (cleanTitle.length === 0) {
      return null;
    }

    const language = params.language ?? "fi";
    const cleanTerm = params.searchTerm?.trim();
    const hasSearchTerm = cleanTerm !== undefined && cleanTerm.length > 0;

    try {
      const queryParams = new URLSearchParams({
        action: "query",
        prop: "extracts|info",
        explaintext: "1",
        exchars: String(hasSearchTerm ? FULL_EXTRACT_CHAR_LIMIT : INTRO_CHAR_LIMIT),
        inprop: "url",
        redirects: "1",
        titles: cleanTitle,
        format: "json",
      });
      if (!hasSearchTerm) {
        queryParams.set("exintro", "1");
      }

      const data = await fetchJsonWithTimeout({
        fetchFn: this.fetchFn,
        url: `https://${language}.wikipedia.org/w/api.php?${queryParams.toString()}`,
        timeoutMs: WIKIPEDIA_TIMEOUT_MS,
        userAgent: WIKIPEDIA_USER_AGENT,
        label: "Wikipedia API",
      });
      const parsed = extractResponseSchema.parse(data);
      const pages = parsed.query?.pages;
      if (!pages) {
        return null;
      }

      return this.extractFirstValidPage(pages, language, cleanTerm);
    } catch (error) {
      this.logger.warn(
        { errorMessage: formatErrorMessage(error), title: cleanTitle, language },
        "message_analysis.wikipedia_read_failed",
      );
      return null;
    }
  }

  private extractFirstValidPage(
    pages: Readonly<
      Record<
        string,
        {
          readonly title?: string | undefined;
          readonly extract?: string | undefined;
          readonly fullurl?: string | undefined;
        }
      >
    >,
    language: WikipediaLanguage,
    searchTerm: string | undefined,
  ): EvidenceItem | null {
    for (const page of Object.values(pages)) {
      const normalized = page.extract?.replace(/\s+/g, " ").trim();
      if (!page.title || !page.fullurl || !normalized || normalized.length === 0) {
        continue;
      }

      const excerpt = this.selectPassage(normalized, searchTerm);
      return {
        sourceType: "wikipedia",
        sourceLabel: language === "fi" ? "Wikipedia" : "Wikipedia (EN)",
        title: page.title,
        snippet: excerpt,
        url: page.fullurl,
      };
    }

    return null;
  }

  private selectPassage(fullText: string, searchTerm: string | undefined): string {
    if (!searchTerm || searchTerm.length === 0) {
      return fullText.slice(0, PASSAGE_WINDOW_CHARS);
    }

    const matchIndex = fullText.toLowerCase().indexOf(searchTerm.toLowerCase());
    if (matchIndex === -1) {
      return fullText.slice(0, PASSAGE_WINDOW_CHARS);
    }

    const start = Math.max(0, matchIndex - PASSAGE_LEAD_BEFORE_MATCH);
    const end = Math.min(fullText.length, start + PASSAGE_WINDOW_CHARS);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < fullText.length ? "…" : "";
    return `${prefix}${fullText.slice(start, end).trim()}${suffix}`;
  }

  private cleanSnippet(raw: string | undefined): string {
    if (!raw) {
      return "";
    }
    return raw
      .replace(/<[^>]+>/g, "")
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim();
  }
}
