import { z } from "zod";
import { formatErrorMessage } from "../../lib/error";
import { fetchJsonWithTimeout } from "../../lib/http";
import { BaseEvidenceClient } from "./base-evidence-client";
import { type EvidenceItem, firstNonEmptyQuery } from "./evidence-types";

const WIKIDATA_USER_AGENT = "apinasaari-slack-suite/0.1 (Slack bot fact-check helper)";
const WIKIDATA_TIMEOUT_MS = 4000;
const MAX_ENTITIES = 2;

const wikidataSearchResponseSchema = z.object({
  search: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1).optional(),
        description: z.string().min(1).optional(),
        concepturi: z.url().optional(),
      }),
    )
    .default([]),
});

export class WikidataClient extends BaseEvidenceClient {
  public async lookup(queries: readonly string[]): Promise<readonly EvidenceItem[]> {
    const primaryQuery = firstNonEmptyQuery(queries);
    if (!primaryQuery) {
      return [];
    }

    try {
      const fiItems = await this.searchLanguage("fi", primaryQuery);
      if (fiItems.length > 0) {
        return fiItems;
      }
      return await this.searchLanguage("en", primaryQuery);
    } catch (error) {
      this.logger.warn(
        { errorMessage: formatErrorMessage(error), query: primaryQuery },
        "message_analysis.wikidata_lookup_failed",
      );
      return [];
    }
  }

  private async searchLanguage(
    language: "fi" | "en",
    query: string,
  ): Promise<readonly EvidenceItem[]> {
    const params = new URLSearchParams({
      action: "wbsearchentities",
      search: query,
      language,
      uselang: language,
      limit: String(MAX_ENTITIES),
      format: "json",
    });

    const data = await fetchJsonWithTimeout({
      fetchFn: this.fetchFn,
      url: `https://www.wikidata.org/w/api.php?${params.toString()}`,
      timeoutMs: WIKIDATA_TIMEOUT_MS,
      userAgent: WIKIDATA_USER_AGENT,
      label: "Wikidata API",
    });

    const parsed = wikidataSearchResponseSchema.parse(data);
    const items: EvidenceItem[] = [];
    for (const entity of parsed.search) {
      if (!entity.label || !entity.description) {
        continue;
      }
      items.push({
        sourceType: "wikidata",
        sourceLabel: "Wikidata",
        title: entity.label,
        snippet: `${entity.label} (${entity.id}): ${entity.description}`,
        url: `https://www.wikidata.org/wiki/${encodeURIComponent(entity.id)}`,
      });
    }

    return items;
  }
}
