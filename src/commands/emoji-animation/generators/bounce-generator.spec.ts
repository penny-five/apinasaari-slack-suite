import { Animation, type Frame } from "imagescript";
import { describe, expect, it } from "vitest";
import {
  createNoisySprite,
  getOpaqueBounds,
  type OpaqueBox,
} from "../../../../tests/fixtures/emoji-animation";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { EmojiAnimationUserError } from "../errors";
import { BounceGenerator } from "./bounce-generator";

const createTestSprite = (width: number, height: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 12; y < height - 12; y += 1) {
    for (let x = 24; x < width - 24; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = Math.min(255, x * 2);
      data[offset + 1] = Math.min(255, y * 2);
      data[offset + 2] = 60;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
};

const requireFrame = (decoded: Animation, index: number): Frame => {
  const frame = decoded.frames[index];
  if (frame === undefined) {
    throw new Error(`Expected decoded frame at index ${index}`);
  }
  return frame;
};

const requireOpaqueBounds = (frame: Frame): OpaqueBox => {
  const box = getOpaqueBounds(frame);
  if (box === null) {
    throw new Error("Expected opaque pixels in decoded frame");
  }
  return box;
};

/** Bounding box of non-shadow sprite pixels (excludes the neutral-grey floor shadow). */
const requireSpriteBounds = (frame: Frame): OpaqueBox => {
  let left = frame.width;
  let right = -1;
  let top = frame.height;
  let bottom = -1;

  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const offset = (y * frame.width + x) * 4;
      const alpha = frame.image.bitmap[offset + 3] ?? 0;
      const blue = frame.image.bitmap[offset + 2] ?? 0;
      if (alpha > 0 && blue < 90) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }

  if (right < left || bottom < top) {
    throw new Error("Expected sprite pixels in decoded frame");
  }

  return {
    left,
    top,
    right: right + 1,
    bottom: bottom + 1,
    width: right - left + 1,
    height: bottom - top + 1,
  };
};

/** Horizontal width of opaque shadow pixels along a single floor row. */
const measureRowWidth = (frame: Frame, y: number): number => {
  let left = frame.width;
  let right = -1;
  for (let x = 0; x < frame.width; x += 1) {
    if ((frame.image.bitmap[(y * frame.width + x) * 4 + 3] ?? 0) > 0) {
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  return right >= left ? right - left + 1 : 0;
};

describe("BounceGenerator", () => {
  it("generates a 128x128 16-frame GIF89a with grounded squash, airborne stretch, and dynamic floor shadow", async () => {
    const sprite = createTestSprite(128, 128);
    const generator = new BounceGenerator();
    const gifBytes = generator.generate(sprite);

    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
    expect(new TextDecoder().decode(gifBytes.subarray(0, 6))).toBe("GIF89a");

    const decoded = await Animation.decode(gifBytes);
    expect(decoded.width).toBe(128);
    expect(decoded.height).toBe(128);
    expect(decoded.length).toBe(16);
    expect(decoded.loopCount).toBe(Number.POSITIVE_INFINITY);

    for (const frame of decoded.frames) {
      expect(frame.duration).toBeGreaterThanOrEqual(30);
      expect(frame.duration).toBeLessThanOrEqual(50);
      expect(frame.disposalMode).toBe("background");
    }

    const impactFrame = requireFrame(decoded, 0);
    const maxSquashFrame = requireFrame(decoded, 1);
    const recoilFrame = requireFrame(decoded, 2);
    const launchFrame = requireFrame(decoded, 4);
    const apexFrame = requireFrame(decoded, 9);
    const preImpactFrame = requireFrame(decoded, 15);

    expect(maxSquashFrame.duration).toBeGreaterThan(impactFrame.duration);

    const impactBox = requireSpriteBounds(impactFrame);
    const squashBox = requireSpriteBounds(maxSquashFrame);
    const recoilBox = requireSpriteBounds(recoilFrame);
    const launchBox = requireSpriteBounds(launchFrame);
    const apexBox = requireSpriteBounds(apexFrame);
    const preImpactBox = requireSpriteBounds(preImpactFrame);

    // Three grounded frames stay anchored to the floor while squeezing and recoiling.
    expect(impactBox.bottom).toBe(119);
    expect(squashBox.bottom).toBe(119);
    expect(recoilBox.bottom).toBe(119);

    // Peak squash is wider and shorter than the neutral apex frame.
    expect(squashBox.width).toBeGreaterThan(apexBox.width);
    expect(squashBox.height).toBeLessThan(apexBox.height);
    expect(squashBox.height).toBeLessThan(impactBox.height);
    expect(squashBox.height).toBeLessThan(recoilBox.height);

    // High-speed launch and pre-impact frames stretch vertically and narrow horizontally.
    expect(launchBox.height).toBeGreaterThan(apexBox.height);
    expect(launchBox.width).toBeLessThan(apexBox.width);
    expect(preImpactBox.height).toBeGreaterThan(apexBox.height);
    expect(preImpactBox.width).toBeLessThan(apexBox.width);

    // Apex lifts clearly off the floor while a smaller oval shadow remains at floor level.
    expect(apexBox.bottom).toBe(88);
    const groundedShadowWidth = measureRowWidth(maxSquashFrame, 121);
    const apexShadowWidth = measureRowWidth(apexFrame, 119);
    expect(apexShadowWidth).toBeGreaterThan(10);
    expect(groundedShadowWidth).toBeGreaterThan(apexShadowWidth);

    // Top-left corner stays transparent and margins stay intact.
    expect(maxSquashFrame.image.bitmap[3]).toBe(0);
    expect(squashBox.left).toBeGreaterThan(0);
    expect(apexBox.top).toBeGreaterThan(0);
  });

  it("keeps full-bleed square, wide, and tall emojis strictly inside full 128x128 frames", async () => {
    const generator = new BounceGenerator();
    const shapes = [
      [128, 128],
      [128, 36],
      [36, 128],
    ] as const;

    for (const [width, height] of shapes) {
      const data = new Uint8Array(width * height * 4);
      data.fill(255);
      const gifBytes = generator.generate({ width, height, data });
      const decoded = await Animation.decode(gifBytes);

      expect(decoded.width).toBe(128);
      expect(decoded.height).toBe(128);
      expect(decoded.length).toBe(16);

      for (const frame of decoded.frames) {
        expect(frame.xOffset).toBe(0);
        expect(frame.yOffset).toBe(0);
        expect(frame.width).toBe(128);
        expect(frame.height).toBe(128);

        const box = requireOpaqueBounds(frame);
        expect(box.left).toBeGreaterThanOrEqual(4);
        expect(box.right).toBeLessThanOrEqual(124);
        expect(box.top).toBeGreaterThanOrEqual(4);
        expect(box.bottom).toBeLessThanOrEqual(124);
      }
    }
  });

  it("keeps high-entropy images under Slack's 128 KB custom emoji limit", () => {
    const noisy = createNoisySprite(128, 128);
    const generator = new BounceGenerator();
    const gifBytes = generator.generate(noisy);
    expect(gifBytes.byteLength).toBeLessThanOrEqual(131_072);
  });

  it("rejects completely transparent images", () => {
    const empty: RgbaImage = {
      width: 32,
      height: 32,
      data: new Uint8Array(32 * 32 * 4),
    };
    const generator = new BounceGenerator();
    expect(() => generator.generate(empty)).toThrow(EmojiAnimationUserError);
  });
});
