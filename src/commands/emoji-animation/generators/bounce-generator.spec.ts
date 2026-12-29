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

describe("BounceGenerator", () => {
  it("generates a 128x128 16-frame transparent GIF89a with grounded squash and airborne stretch", async () => {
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

    // Deepest squeeze holds slightly longer than initial impact so compression reads clearly.
    expect(maxSquashFrame.duration).toBeGreaterThan(impactFrame.duration);

    const impactBox = requireOpaqueBounds(impactFrame);
    const squashBox = requireOpaqueBounds(maxSquashFrame);
    const recoilBox = requireOpaqueBounds(recoilFrame);
    const launchBox = requireOpaqueBounds(launchFrame);
    const apexBox = requireOpaqueBounds(apexFrame);
    const preImpactBox = requireOpaqueBounds(preImpactFrame);

    // Three grounded frames stay anchored to the floor while squeezing and recoiling.
    expect(impactBox.bottom).toBe(124);
    expect(squashBox.bottom).toBe(124);
    expect(recoilBox.bottom).toBe(124);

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

    // Apex reaches full jump height while keeping top-left transparent and margins intact.
    expect(apexBox.bottom).toBe(91);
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
