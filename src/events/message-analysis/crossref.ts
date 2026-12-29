import { z } from "zod";
import { formatErrorMessage } from "../../lib/error";
import { fetchJsonWithTimeout } from "../../lib/http";
import { BaseEvidenceClient } from "./base-evidence-client";
import { type EvidenceItem, firstNonEmptyQuery } from "./evidence-types";

const CROSSREF_USER_AGENT = "apinasaari-slack-suite/0.1 (Slack bot fact-check helper)";
const CROSSREF_TIMEOUT_MS = 4000;
const MAX_WORKS = 2;
const MAX_SNIPPET_LENGTH = 500;

const crossRefWorkSchema = z.object({
  DOI: z.string().min(1).optional(),
  title: z.array(z.string().min(1)).optional(),
  "container-title": z.array(z.string().min(1)).optional(),
  abstract: z.string().optional(),
  published: z
    .object({
      "date-parts": z.array(z.array(z.number().int())).optional(),
    })
    .optional(),
});

const crossRefResponseSchema = z.object({
  message: z
    .object({
      items: z.array(crossRefWorkSchema).default([]),
    })
    .optional(),
});

export class CrossRefClient extends BaseEvidenceClient {
  public async lookup(queries: readonly string[]): Promise<readonly EvidenceItem[]> {
    const primaryQuery = firstNonEmptyQuery(queries);
    if (!primaryQuery) {
      return [];
    }

    try {
      const params = new URLSearchParams({
        query: primaryQuery,
        rows: String(MAX_WORKS),
        select: "DOI,title,container-title,published,abstract",
      });

      const data = await fetchJsonWithTimeout({
        fetchFn: this.fetchFn,
        url: `https://api.crossref.org/works?${params.toString()}`,
        timeoutMs: CROSSREF_TIMEOUT_MS,
        userAgent: CROSSREF_USER_AGENT,
        label: "CrossRef API",
      });

      const parsed = crossRefResponseSchema.parse(data);
      const works = parsed.message?.items ?? [];
      return this.mapWorks(works);
    } catch (error) {
      this.logger.warn(
        { errorMessage: formatErrorMessage(error), query: primaryQuery },
        "message_analysis.crossref_lookup_failed",
      );
      return [];
    }
  }

  private mapWorks(works: readonly z.infer<typeof crossRefWorkSchema>[]): EvidenceItem[] {
    const items: EvidenceItem[] = [];
    for (const work of works) {
      const mapped = this.mapSingleWork(work);
      if (mapped !== null) {
        items.push(mapped);
      }
    }
    return items;
  }

  private mapSingleWork(work: z.infer<typeof crossRefWorkSchema>): EvidenceItem | null {
    const title = work.title?.[0]?.trim();
    const doi = work.DOI?.trim();
    if (!title || !doi) {
      return null;
    }

    const journal = work["container-title"]?.[0]?.trim();
    const year = work.published?.["date-parts"]?.[0]?.[0];
    const sourceLabel = this.formatSourceLabel(journal, year);
    const abstractText = this.stripMarkup(work.abstract);
    const snippet =
      abstractText !== undefined
        ? abstractText.slice(0, MAX_SNIPPET_LENGTH)
        : `${title} (${sourceLabel})`;

    return {
      sourceType: "crossref",
      sourceLabel,
      title,
      snippet,
      url: `https://doi.org/${encodeURI(doi)}`,
    };
  }

  private formatSourceLabel(journal: string | undefined, year: number | undefined): string {
    if (journal && year !== undefined) {
      return `${journal}, ${year}`;
    }
    if (journal) {
      return journal;
    }
    if (year !== undefined) {
      return `CrossRef, ${year}`;
    }
    return "CrossRef";
  }

  private stripMarkup(raw: string | undefined): string | undefined {
    if (!raw) {
      return undefined;
    }
    const cleaned = raw
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned.length > 0 ? cleaned : undefined;
  }
}
