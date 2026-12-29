export type ClaimDomain = "general" | "science_health" | "history_politics";

export interface EvidenceItem {
  readonly sourceType: "wikipedia" | "wikidata" | "crossref";
  readonly sourceLabel: string;
  readonly title: string;
  readonly snippet: string;
  readonly url: string;
}

export const firstNonEmptyQuery = (queries: readonly string[]): string | undefined => {
  return queries.map((query) => query.trim()).find((query) => query.length > 0);
};
