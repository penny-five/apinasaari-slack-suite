import { describe, expect, it, vi } from "vitest";
import { VisionDescriber } from "./vision-describer";

describe("VisionDescriber", () => {
  it("returns undefined without calling AI when no images are provided", async () => {
    const mockRun = vi.fn();
    const mockAi = { run: mockRun } as unknown as Ai;

    const describer = new VisionDescriber();
    expect(await describer.describe(mockAi, [])).toBeUndefined();
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("encodes images as base64 data URIs and calls gemma-4-26b-a4b-it", async () => {
    const mockRun = vi.fn().mockResolvedValue({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: "Kuvakaappaus uutisesta: Suomi liittyi EU:hun 1995.",
          },
        },
      ],
    });
    const mockAi = { run: mockRun } as unknown as Ai;

    const describer = new VisionDescriber();
    const result = await describer.describe(mockAi, [
      { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" },
    ]);

    expect(result).toBe("Kuvakaappaus uutisesta: Suomi liittyi EU:hun 1995.");
    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(mockRun.mock.calls[0]?.[0]).toBe("@cf/google/gemma-4-26b-a4b-it");

    const callInput = mockRun.mock.calls[0]?.[1] as {
      messages: Array<{ content: unknown }>;
    };
    const userContent = callInput.messages[1]?.content as Array<{
      type: string;
      image_url?: { url: string };
    }>;
    expect(userContent[1]).toEqual({
      type: "image_url",
      image_url: { url: "data:image/png;base64,AQID" },
    });
  });
});
