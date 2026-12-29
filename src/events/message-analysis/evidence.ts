import type { AppLogger } from "../../lib/logger";
import { CrossRefClient } from "./crossref";
import type { ClaimDomain, EvidenceItem } from "./evidence-types";
import { WikidataClient } from "./wikidata";
import { WikipediaClient } from "./wikipedia";

const MAX_EVIDENCE_ITEMS = 6;

interface EvidenceGathererOptions {
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
}

export class EvidenceGatherer {
  private readonly wikipedia: WikipediaClient;
  private readonly wikidata: WikidataClient;
  private readonly crossref: CrossRefClient;

  public constructor(options: EvidenceGathererOptions) {
    this.wikipedia = new WikipediaClient(options);
    this.wikidata = new WikidataClient(options);
    this.crossref = new CrossRefClient(options);
  }

  public async gather(params: {
    readonly queries: readonly string[];
    readonly claimDomain: ClaimDomain;
  }): Promise<readonly EvidenceItem[]> {
    const lookups: Array<Promise<readonly EvidenceItem[]>> = [
      this.wikipedia.lookup(params.queries),
      this.wikidata.lookup(params.queries),
    ];

    if (params.claimDomain === "science_health") {
      lookups.push(this.crossref.lookup(params.queries));
    }

    const settled = await Promise.allSettled(lookups);
    const merged: EvidenceItem[] = [];
    const seenUrls = new Set<string>();

    for (const outcome of settled) {
      if (outcome.status !== "fulfilled") {
        continue;
      }
      for (const item of outcome.value) {
        if (merged.length >= MAX_EVIDENCE_ITEMS) {
          return merged;
        }
        if (!seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          merged.push(item);
        }
      }
    }

    return merged;
  }
}
