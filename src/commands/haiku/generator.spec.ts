import { describe, expect, it, vi } from "vitest";
import { HaikuGenerator } from "./generator";

const createMockAi = (
  result: unknown,
): { readonly ai: Ai; readonly run: ReturnType<typeof vi.fn> } => {
  const run = vi.fn().mockResolvedValue(result);
  return {
    ai: { run } as unknown as Ai,
    run,
  };
};

describe("HaikuGenerator", () => {
  it("normalizes whitespace in subjects", () => {
    expect(HaikuGenerator.normalizeSubject("  syksyinen   metsä\tja\nkahvi  ")).toBe(
      "syksyinen metsä ja kahvi",
    );
  });

  it("calls Workers AI with Gemma 4 and sanitizes fenced/quoted haiku output", async () => {
    const { ai, run } = createMockAi({
      choices: [
        {
          message: {
            content: '```\n"Aamun sumussa!\nkahvi höyryää hiljaa\nsyksy hengittää!"\n```',
          },
        },
      ],
    });

    const generator = new HaikuGenerator();
    const haiku = await generator.generate(ai, "  aamukahvi syksyllä  ");

    expect(haiku).toBe("Aamun sumussa\nkahvi höyryää hiljaa\nsyksy hengittää");
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      "@cf/google/gemma-4-26b-a4b-it",
      expect.objectContaining({
        max_completion_tokens: 128,
        temperature: 0.7,
        chat_template_kwargs: { enable_thinking: false },
        messages: [
          expect.objectContaining({ role: "system" }),
          { role: "user", content: "<aihe>aamukahvi syksyllä</aihe>" },
        ],
      }),
    );
  });

  it("rejects empty subjects before calling Workers AI", async () => {
    const { ai, run } = createMockAi({});
    const generator = new HaikuGenerator();

    await expect(generator.generate(ai, "   ")).rejects.toThrow("Haiku subject must not be empty");
    expect(run).not.toHaveBeenCalled();
  });

  it("throws when Workers AI returns null or blank content", async () => {
    const { ai } = createMockAi({
      choices: [{ finish_reason: "length", message: { content: null } }],
    });
    const generator = new HaikuGenerator();

    await expect(generator.generate(ai, "sauna")).rejects.toThrow(
      "Workers AI returned an empty haiku response (finish_reason: length)",
    );
  });

  it("throws when Workers AI response does not match expected schema", async () => {
    const { ai } = createMockAi({ unexpected: true });
    const generator = new HaikuGenerator();

    await expect(generator.generate(ai, "sauna")).rejects.toThrow();
  });
});
