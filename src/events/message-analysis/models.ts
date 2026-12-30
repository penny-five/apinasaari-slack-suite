import type { MessageCategoryKey } from "./categories";

// Free-tier verified Workers AI models (10,000 Neurons/day allocation).
// Paid-only models (kimi-k2.6+, glm-5.x, deepseek-v4-*) are intentionally excluded.
export const ANALYSIS_MODEL = "@cf/openai/gpt-oss-120b" as const satisfies keyof AiModels;
export const VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it" as const satisfies keyof AiModels;

export const VERDICT_VALUES = [
  "totta",
  "enimmakseen_totta",
  "sekoitus",
  "enimmakseen_epatotta",
  "epatotta",
  "harhaanjohtava",
  "ei_vahvistettavissa",
] as const;

export type FactCheckVerdict = (typeof VERDICT_VALUES)[number];

type ClaimKind = "explicit" | "implicit";

export interface MessageAnalysisImage {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
}

export interface AnalyzedSubClaim {
  readonly proposition: string;
  readonly kind: ClaimKind;
  readonly operationalization: string | null;
}

export interface MessageAnalysisIntake {
  readonly categories: readonly MessageCategoryKey[];
  readonly summaryClaim: string | null;
  readonly isImplicit: boolean;
  readonly subClaims: readonly AnalyzedSubClaim[];
}

export interface FactCheckSource {
  readonly title: string;
  readonly sourceLabel: string;
  readonly url: string;
}

export interface FactCheckResult {
  readonly verdict: FactCheckVerdict;
  readonly claim: string;
  readonly isImplicit: boolean;
  readonly explanation: string;
  readonly sources: readonly FactCheckSource[];
}
