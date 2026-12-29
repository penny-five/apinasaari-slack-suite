import { z } from "zod";

const chatCompletionResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({
          content: z.string().nullable(),
        }),
      }),
    )
    .min(1),
});

export const extractChatCompletionContent = (
  result: unknown,
  emptyErrorMessage: string,
): string => {
  const parsed = chatCompletionResponseSchema.parse(result);
  const firstChoice = parsed.choices[0];
  const content = firstChoice?.message.content;
  if (!content) {
    const finishReason = firstChoice?.finish_reason ?? "unknown";
    throw new Error(`${emptyErrorMessage} (finish_reason: ${finishReason})`);
  }
  return content;
};

export const normalizePromptText = (
  rawText: string | undefined,
  maxLength: number,
): string | undefined => {
  if (rawText === undefined) {
    return undefined;
  }
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  return trimmed.slice(0, maxLength);
};

export const parseAiJsonOutput = (rawContent: string, errorMessage: string): unknown => {
  const unwrapped = rawContent
    .trim()
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```$/, "")
    .trim();

  try {
    return JSON.parse(unwrapped);
  } catch {
    throw new Error(errorMessage);
  }
};
