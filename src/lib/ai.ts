import { z } from "zod";

const chatToolCallSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.string().optional(),
  function: z.object({
    name: z.string().min(1),
    arguments: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
  }),
});

const chatCompletionResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({
          content: z.string().nullable().optional(),
          tool_calls: z.array(chatToolCallSchema).nullable().optional(),
        }),
      }),
    )
    .min(1),
});

export interface ChatToolCall {
  readonly id: string;
  readonly name: string;
  readonly argumentsJson: string;
}

interface ChatCompletionTurn {
  readonly content: string | null;
  readonly toolCalls: readonly ChatToolCall[];
  readonly finishReason: string;
}

const mapRawToolCalls = (
  rawToolCalls: readonly z.infer<typeof chatToolCallSchema>[],
): ChatToolCall[] => {
  return rawToolCalls.map((call, index) => {
    const rawArgs = call.function.arguments;
    const argumentsJson = typeof rawArgs === "string" ? rawArgs : JSON.stringify(rawArgs ?? {});
    return {
      id: call.id ?? `call_${index + 1}`,
      name: call.function.name,
      argumentsJson,
    };
  });
};

export const extractChatCompletionTurn = (result: unknown): ChatCompletionTurn => {
  const parsed = chatCompletionResponseSchema.parse(result);
  const firstChoice = parsed.choices[0];
  const rawMessage = firstChoice?.message;
  const finishReason = firstChoice?.finish_reason ?? "unknown";
  const content = rawMessage?.content ?? null;
  const toolCalls = mapRawToolCalls(rawMessage?.tool_calls ?? []);

  return {
    content,
    toolCalls,
    finishReason,
  };
};

export const extractChatCompletionContent = (
  result: unknown,
  emptyErrorMessage: string,
): string => {
  const turn = extractChatCompletionTurn(result);
  if (!turn.content) {
    throw new Error(`${emptyErrorMessage} (finish_reason: ${turn.finishReason})`);
  }
  return turn.content;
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
