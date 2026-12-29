import { Animation } from "imagescript";
import { describe, expect, it } from "vitest";
import { createNoisySprite, getOpaqueBounds } from "../../../../tests/fixtures/emoji-animation";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { EmojiAnimationUserError } from "../errors";
import { PartyGenerator } from "./party-generator";

const createGrayscaleSprite = (width: number, height: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 16; y < height - 16; y += 1) {
    for (let x = 16; x < width - 16; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = 190;
      data[offset + 1] = 190;
      data[offset + 2] = 190;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
};

const sampleCenterRgb = (
  bitmap: Uint8ClampedArray,
  width: number,
  height: number,
): readonly [number, number, number] => {
  const offset = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
  return [bitmap[offset] ?? 0, bitmap[offset + 1] ?? 0, bitmap[offset + 2] ?? 0];
};

describe("PartyGenerator", () => {
  it("generates a 128x128 10-frame GIF89a with distinct rainbow-tinted local palettes", async () => {
    const sprite = createGrayscaleSprite(128, 128);
    const generator = new PartyGenerator();
    const gifBytes = generator.generate(sprite);

    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
    expect(new TextDecoder().decode(gifBytes.subarray(0, 6))).toBe("GIF89a");

    const decoded = await Animation.decode(gifBytes);
    expect(decoded.width).toBe(128);
    expect(decoded.height).toBe(128);
    expect(decoded.length).toBe(10);
    expect(decoded.loopCount).toBe(Number.POSITIVE_INFINITY);

    const centerColors = new Set<string>();
    for (const frame of decoded.frames) {
      expect(frame.duration).toBe(50);
      expect(frame.disposalMode).toBe("background");
      expect(getOpaqueBounds(frame)).not.toBeNull();
      const [r, g, b] = sampleCenterRgb(frame.image.bitmap, frame.width, frame.height);
      centerColors.add(`${r},${g},${b}`);
    }

    // Rainbow tinting produces distinct hues across frames even for grayscale input.
    expect(centerColors.size).toBeGreaterThanOrEqual(8);
  });

  it("keeps high-entropy images under Slack's 128 KB custom emoji limit", () => {
    const noisy = createNoisySprite(128, 128);
    const generator = new PartyGenerator();
    const gifBytes = generator.generate(noisy);
    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
  });

  it("rejects completely transparent images", () => {
    const empty: RgbaImage = {
      width: 32,
      height: 32,
      data: new Uint8Array(32 * 32 * 4),
    };
    const generator = new PartyGenerator();
    expect(() => generator.generate(empty)).toThrow(EmojiAnimationUserError);
  });
});
