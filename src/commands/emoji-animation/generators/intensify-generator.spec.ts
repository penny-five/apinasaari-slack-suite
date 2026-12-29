import { Animation } from "imagescript";
import { describe, expect, it } from "vitest";
import { createNoisySprite, getOpaqueBounds } from "../../../../tests/fixtures/emoji-animation";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { EmojiAnimationUserError } from "../errors";
import { IntensifyGenerator } from "./intensify-generator";

const createTestSprite = (width: number, height: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 12; y < height - 12; y += 1) {
    for (let x = 12; x < width - 12; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = 220;
      data[offset + 1] = 80;
      data[offset + 2] = 60;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
};

describe("IntensifyGenerator", () => {
  it("generates a 128x128 8-frame rapid shake GIF89a without zooming past the canvas", async () => {
    const sprite = createTestSprite(128, 128);
    const generator = new IntensifyGenerator();
    const gifBytes = generator.generate(sprite);

    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
    expect(new TextDecoder().decode(gifBytes.subarray(0, 6))).toBe("GIF89a");

    const decoded = await Animation.decode(gifBytes);
    expect(decoded.width).toBe(128);
    expect(decoded.height).toBe(128);
    expect(decoded.length).toBe(8);
    expect(decoded.loopCount).toBe(Number.POSITIVE_INFINITY);

    const leftPositions = new Set<number>();
    const topPositions = new Set<number>();

    for (const frame of decoded.frames) {
      expect(frame.duration).toBe(30);
      expect(frame.disposalMode).toBe("background");
      const bounds = getOpaqueBounds(frame);
      expect(bounds).not.toBeNull();
      if (bounds !== null) {
        // Without zoom, the sprite fits comfortably inside 128x128 while shaking.
        expect(bounds.height).toBeLessThanOrEqual(112);
        leftPositions.add(bounds.left);
        topPositions.add(bounds.top);
      }
    }

    expect(leftPositions.size).toBeGreaterThanOrEqual(4);
    expect(topPositions.size).toBeGreaterThanOrEqual(4);
  });

  it("keeps high-entropy images under Slack's 128 KB custom emoji limit", () => {
    const noisy = createNoisySprite(128, 128);
    const generator = new IntensifyGenerator();
    const gifBytes = generator.generate(noisy);
    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
  });

  it("rejects completely transparent images", () => {
    const empty: RgbaImage = {
      width: 32,
      height: 32,
      data: new Uint8Array(32 * 32 * 4),
    };
    const generator = new IntensifyGenerator();
    expect(() => generator.generate(empty)).toThrow(EmojiAnimationUserError);
  });
});
