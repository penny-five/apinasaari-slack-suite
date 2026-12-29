import { describe, expect, it } from "vitest";
import { GifEncoder } from "./gif-encoder";

describe("GifEncoder", () => {
  it("rejects mismatched frameDelaysCs length or out-of-range delays", () => {
    const encoder = new GifEncoder();
    const paletteRgb = new Uint8Array(4 * 3);
    const lzwSubBlocks = encoder.encodeFrameLzw(new Uint8Array(4), 2);
    const uniqueFrames = [{ left: 0, top: 0, width: 2, height: 2, lzwSubBlocks }];

    expect(() =>
      encoder.assembleGif({
        width: 2,
        height: 2,
        paletteRgb,
        colorTableSize: 4,
        transparentIndex: 0,
        uniqueFrames,
        frameOrder: [0, 0],
        frameDelaysCs: [4],
      }),
    ).toThrow("GIF frame delay count (1) must match frame count (2)");

    expect(() =>
      encoder.assembleGif({
        width: 2,
        height: 2,
        paletteRgb,
        colorTableSize: 4,
        transparentIndex: 0,
        uniqueFrames,
        frameOrder: [0],
        frameDelaysCs: [-1],
      }),
    ).toThrow("Invalid GIF frame delay: -1");

    expect(() =>
      encoder.assembleGif({
        width: 2,
        height: 2,
        paletteRgb,
        colorTableSize: 4,
        transparentIndex: 0,
        uniqueFrames,
        frameOrder: [0],
        frameDelaysCs: [70_000],
      }),
    ).toThrow("Invalid GIF frame delay: 70000");
  });
});
