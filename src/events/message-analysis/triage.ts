import { z } from "zod";
import { normalizePromptText } from "../../lib/ai";
import {
  type ClefNoulQuestion,
  FACTUAL_CLAIM_QUESTION,
  MESSAGE_CATEGORIES,
  type MessageCategoryKey,
} from "./categories";

const CLEF_MODEL_ID = "@cf/cloudflare/clef-flash";
const CLEF_MODEL_SELECTOR = "clef-flash";
const MAX_STATE_LENGTH = 4000;
const CATEGORY_THRESHOLD = 0.65;
const SATIRE_GUARD_THRESHOLD = 0.7;
const FACTUAL_CLAIM_THRESHOLD = 0.35;
const MAX_DISPLAYED_TAGS = 4;
const EPISTEMIC_TRIGGER_CATEGORIES: ReadonlySet<MessageCategoryKey> = new Set([
  "disinformation",
  "propaganda",
  "influenceOps",
  "missingContext",
  "conspiracy",
  "pseudoscience",
]);

export interface MessageAnalysisImage {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
}

interface ClefTriageInput {
  readonly text?: string;
  readonly images: readonly MessageAnalysisImage[];
  readonly contextLines?: readonly string[];
}

interface ClefTriageResult {
  readonly categories: readonly MessageCategoryKey[];
  readonly shouldFactCheck: boolean;
  readonly factualClaimProbability: number;
  readonly satireProbability: number;
}

const clefNoulAnswerSchema = z.object({
  type: z.literal("noul"),
  noul: z.number().min(0).max(1),
});

const clefResponseSchema = z.object({
  answers: z.record(z.string(), clefNoulAnswerSchema),
});

interface ClefImagePayload {
  readonly content_type: string;
  readonly base64: string;
}

interface ClefRequestPayload {
  readonly model: string;
  readonly state: string;
  readonly questions: Record<string, ClefNoulQuestion>;
  readonly images?: readonly ClefImagePayload[];
}

export class ClefTriage {
  public static readonly MODEL = CLEF_MODEL_ID;
  public static readonly CATEGORY_THRESHOLD = CATEGORY_THRESHOLD;
  public static readonly FACTUAL_CLAIM_THRESHOLD = FACTUAL_CLAIM_THRESHOLD;
  public static readonly SATIRE_GUARD_THRESHOLD = SATIRE_GUARD_THRESHOLD;
  public static readonly MAX_DISPLAYED_TAGS = MAX_DISPLAYED_TAGS;

  public async evaluate(ai: Ai, input: ClefTriageInput): Promise<ClefTriageResult> {
    const normalizedText = normalizePromptText(input.text, MAX_STATE_LENGTH);
    if (normalizedText === undefined && input.images.length === 0) {
      throw new Error("Clef triage requires non-empty text or at least one image");
    }

    const payload = this.buildPayload(normalizedText, input.images, input.contextLines);
    const runModel = ai.run.bind(ai) as (
      model: string,
      body: ClefRequestPayload,
    ) => Promise<unknown>;
    const rawResponse = await runModel(ClefTriage.MODEL, payload);
    const parsed = clefResponseSchema.parse(rawResponse);

    return this.interpretAnswers(parsed.answers);
  }

  private buildPayload(
    text: string | undefined,
    images: readonly MessageAnalysisImage[],
    contextLines: readonly string[] | undefined,
  ): ClefRequestPayload {
    const questions: Record<string, ClefNoulQuestion> = {
      hasFactualClaim: FACTUAL_CLAIM_QUESTION,
    };
    for (const category of MESSAGE_CATEGORIES) {
      questions[category.key] = category.question;
    }

    const encodedImages: ClefImagePayload[] = images.map((image) => {
      return {
        content_type: image.mimeType,
        base64: Buffer.from(image.bytes).toString("base64"),
      };
    });

    const targetBody = text ?? "Evaluate the attached image or images.";
    const state =
      contextLines && contextLines.length > 0
        ? `Previous channel messages (context only):\n${contextLines.join("\n")}\n\nTarget message to evaluate:\n${targetBody}`
        : targetBody;
    if (encodedImages.length > 0) {
      return {
        model: CLEF_MODEL_SELECTOR,
        state,
        questions,
        images: encodedImages,
      };
    }

    return {
      model: CLEF_MODEL_SELECTOR,
      state,
      questions,
    };
  }

  private interpretAnswers(
    answers: Readonly<Record<string, { readonly type: "noul"; readonly noul: number }>>,
  ): ClefTriageResult {
    const triggered: Array<{ readonly key: MessageCategoryKey; readonly score: number }> = [];

    for (const category of MESSAGE_CATEGORIES) {
      const answer = answers[category.key];
      if (answer && answer.noul >= CATEGORY_THRESHOLD) {
        triggered.push({ key: category.key, score: answer.noul });
      }
    }

    triggered.sort((a, b) => b.score - a.score);
    const categories = triggered.slice(0, MAX_DISPLAYED_TAGS).map((entry) => entry.key);

    const answerMap = new Map(Object.entries(answers));
    const factualClaimProbability = answerMap.get("hasFactualClaim")?.noul ?? 0;
    const satireProbability = answerMap.get("satire")?.noul ?? 0;
    const hasEpistemicCategory = categories.some((category) =>
      EPISTEMIC_TRIGGER_CATEGORIES.has(category),
    );
    const shouldFactCheck =
      (factualClaimProbability >= FACTUAL_CLAIM_THRESHOLD || hasEpistemicCategory) &&
      satireProbability < SATIRE_GUARD_THRESHOLD;

    return {
      categories,
      shouldFactCheck,
      factualClaimProbability,
      satireProbability,
    };
  }
}
