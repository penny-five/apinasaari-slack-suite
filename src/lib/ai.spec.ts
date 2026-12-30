import { describe, expect, it } from "vitest";
import {
  extractChatCompletionContent,
  extractChatCompletionTurn,
  normalizePromptText,
  parseAiJsonOutput,
} from "./ai";

describe("ai helpers", () => {
  it("extracts text content and reports finish_reason when content is empty", () => {
    expect(
      extractChatCompletionContent(
        { choices: [{ finish_reason: "stop", message: { content: "hello" } }] },
        "Empty response",
      ),
    ).toBe("hello");

    expect(() =>
      extractChatCompletionContent(
        { choices: [{ finish_reason: "length", message: { content: null } }] },
        "Empty response",
      ),
    ).toThrow("Empty response (finish_reason: length)");
  });

  it("extracts tool calls with both string and object arguments", () => {
    const turn = extractChatCompletionTurn({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "tc_1",
                type: "function",
                function: {
                  name: "search_wikipedia",
                  arguments: '{"query":"Helsinki"}',
                },
              },
              {
                type: "function",
                function: {
                  name: "search_wikidata",
                  arguments: { query: "Suomi" },
                },
              },
            ],
          },
        },
      ],
    });

    expect(turn).toEqual({
      content: null,
      finishReason: "tool_calls",
      toolCalls: [
        {
          id: "tc_1",
          name: "search_wikipedia",
          argumentsJson: '{"query":"Helsinki"}',
        },
        {
          id: "call_2",
          name: "search_wikidata",
          argumentsJson: '{"query":"Suomi"}',
        },
      ],
    });
  });

  it("normalizes prompt text and parses fenced JSON outputs", () => {
    expect(normalizePromptText("   ", 10)).toBeUndefined();
    expect(normalizePromptText("  abcdef  ", 4)).toBe("abcd");
    expect(parseAiJsonOutput('```json\n{"ok":true}\n```', "bad json")).toEqual({ ok: true });
    expect(() => parseAiJsonOutput("not-json", "bad json")).toThrow("bad json");
  });
});
