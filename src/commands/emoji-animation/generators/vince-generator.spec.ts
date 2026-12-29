import { Animation } from "imagescript";
import { describe, expect, it } from "vitest";
import {
  createFullBleedSprite,
  createNoisySprite,
  getOpaqueBounds,
} from "../../../../tests/fixtures/emoji-animation";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { EmojiAnimationUserError } from "../errors";
import { VinceGenerator } from "./vince-generator";

const createSplitToneSprite = (size: number): RgbaImage => {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const isTopHalf = y < size / 2;
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      data[offset] = isTopHalf ? 240 : 20;
      data[offset + 1] = isTopHalf ? 20 : 40;
      data[offset + 2] = isTopHalf ? 20 : 240;
      data[offset + 3] = 255;
    }
  }
  return { width: size, height: size, data };
};

const countRedAndBluePixels = (
  bitmap: Uint8ClampedArray,
): { readonly red: number; readonly blue: number } => {
  let red = 0;
  let blue = 0;
  for (let i = 0; i < bitmap.length; i += 4) {
    if ((bitmap[i + 3] ?? 0) === 0) {
      continue;
    }
    if ((bitmap[i] ?? 0) > 180) {
      red += 1;
    }
    if ((bitmap[i + 2] ?? 0) > 180) {
      blue += 1;
    }
  }
  return { red, blue };
};

describe("VinceGenerator", () => {
  it("generates a 128x128 14-frame GIF89a that holds, tips backwards to the right, and clears", async () => {
    const sprite = createFullBleedSprite(96, 68);
    const generator = new VinceGenerator();
    const gifBytes = generator.generate(sprite);

    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
    expect(new TextDecoder().decode(gifBytes.subarray(0, 6))).toBe("GIF89a");

    const decoded = await Animation.decode(gifBytes);
    expect(decoded.width).toBe(128);
    expect(decoded.height).toBe(128);
    expect(decoded.length).toBe(14);
    expect(decoded.loopCount).toBe(Number.POSITIVE_INFINITY);

    const expectedDurations = [1200, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 230];
    expect(decoded.frames.map((frame) => frame.duration)).toEqual(expectedDurations);

    for (const frame of decoded.frames) {
      expect(frame.disposalMode).toBe("background");
      expect(frame.xOffset).toBe(0);
      expect(frame.yOffset).toBe(0);
      expect(frame.width).toBe(128);
      expect(frame.height).toBe(128);
    }

    const boxes = decoded.frames.slice(0, 13).map((frame) => getOpaqueBounds(frame));
    for (const box of boxes) {
      expect(box).not.toBeNull();
    }

    const firstBox = boxes[0];
    const lastFallBox = boxes[12];
    expect(firstBox).not.toBeNull();
    expect(lastFallBox).not.toBeNull();
    if (firstBox && lastFallBox) {
      expect(firstBox.bottom).toBe(128);
      expect(lastFallBox.bottom).toBe(128);
      expect(lastFallBox.height).toBeLessThan(firstBox.height);
      expect(lastFallBox.left).toBeGreaterThan(firstBox.left);
    }

    for (let i = 1; i < boxes.length; i += 1) {
      const prev = boxes[i - 1];
      const curr = boxes[i];
      if (prev && curr) {
        expect(curr.height).toBeLessThanOrEqual(prev.height);
        expect(curr.left).toBeGreaterThanOrEqual(prev.left);
        expect(curr.bottom).toBe(128);
      }
    }

    const tailFrame = decoded.frames[13];
    expect(tailFrame).toBeDefined();
    if (tailFrame) {
      expect(getOpaqueBounds(tailFrame)).toBeNull();
    }
  });

  it("handles full-bleed square, wide, and tall emojis within Slack's 128 KB limit", async () => {
    const generator = new VinceGenerator();
    const shapes = [
      [128, 128],
      [128, 36],
      [36, 128],
    ] as const;

    for (const [width, height] of shapes) {
      const sprite = createFullBleedSprite(width, height);
      const gifBytes = generator.generate(sprite);
      expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);

      const decoded = await Animation.decode(gifBytes);
      expect(decoded.width).toBe(128);
      expect(decoded.height).toBe(128);
      expect(decoded.length).toBe(14);

      const restFrame = decoded.frames[0];
      expect(restFrame).toBeDefined();
      if (restFrame) {
        const box = getOpaqueBounds(restFrame);
        expect(box).not.toBeNull();
        if (box) {
          expect(box.bottom).toBe(128);
        }
      }
    }
  });

  it("keeps high-entropy images under Slack's 128 KB custom emoji limit", () => {
    const noisy = createNoisySprite(128, 128);
    const generator = new VinceGenerator();
    const gifBytes = generator.generate(noisy);
    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
  });

  it("sinks the lower portion of the emoji past the bottom edge during the late fall", async () => {
    const sprite = createSplitToneSprite(64);
    const decoded = await Animation.decode(new VinceGenerator().generate(sprite));
    const lastFall = decoded.frames[12];
    expect(lastFall).toBeDefined();
    if (lastFall) {
      const counts = countRedAndBluePixels(lastFall.image.bitmap);
      expect(counts.red).toBeGreaterThan(0);
      expect(counts.blue).toBe(0);
    }
  });

  it("rejects completely transparent images", () => {
    const empty: RgbaImage = {
      width: 32,
      height: 32,
      data: new Uint8Array(32 * 32 * 4),
    };
    const generator = new VinceGenerator();
    expect(() => generator.generate(empty)).toThrow(EmojiAnimationUserError);
  });
});
