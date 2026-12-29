import { Animation, type Frame } from "imagescript";
import { describe, expect, it } from "vitest";
import { BounceGenerator } from "./bounce-generator";
import { PomputinUserError } from "./errors";
import type { RgbaImage } from "./image-decoder";

interface OpaqueBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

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

const createNoisySprite = (width: number, height: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  let seed = 1337;
  const nextByte = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed >>> 24) & 0xff;
  };
  for (let i = 0; i < data.length; i += 4) {
    data[i] = nextByte();
    data[i + 1] = nextByte();
    data[i + 2] = nextByte();
    data[i + 3] = 255;
  }
  return { width, height, data };
};

const getOpaqueBounds = (frame: Frame): OpaqueBox => {
  let left = frame.width;
  let right = -1;
  let top = frame.height;
  let bottom = -1;

  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const alpha = frame.image.bitmap[(y * frame.width + x) * 4 + 3] ?? 0;
      if (alpha > 0) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }

  return {
    left: frame.xOffset + left,
    top: frame.yOffset + top,
    right: frame.xOffset + right + 1,
    bottom: frame.yOffset + bottom + 1,
    width: right - left + 1,
    height: bottom - top + 1,
  };
};

describe("BounceGenerator", () => {
  it("generates a 128x128 16-frame transparent bouncing GIF89a with symmetric motion", async () => {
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
      expect(frame.duration).toBe(40);
      expect(frame.disposalMode).toBe("background");
    }

    const frame0 = decoded.frames[0];
    const frame8 = decoded.frames[8];
    const frame1 = decoded.frames[1];
    const frame15 = decoded.frames[15];
    const frame7 = decoded.frames[7];
    const frame9 = decoded.frames[9];

    expect(frame0).toBeDefined();
    expect(frame8).toBeDefined();
    expect(frame1).toBeDefined();
    expect(frame15).toBeDefined();
    expect(frame7).toBeDefined();
    expect(frame9).toBeDefined();

    if (frame0 && frame8 && frame1 && frame15 && frame7 && frame9) {
      const box0 = getOpaqueBounds(frame0);
      const box8 = getOpaqueBounds(frame8);

      expect(box0.width).toBeGreaterThan(box8.width);
      expect(box0.height).toBeLessThan(box8.height);
      expect(box0.bottom).toBe(124);
      expect(box8.bottom).toBe(104);

      expect(frame0.image.bitmap[3]).toBe(0);
      expect(box0.left).toBeGreaterThan(0);
      expect(box0.top).toBeGreaterThan(0);

      expect(frame9.image.bitmap).toEqual(frame7.image.bitmap);
      expect(frame15.image.bitmap).toEqual(frame1.image.bitmap);
    }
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

        const box = getOpaqueBounds(frame);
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
    expect(() => generator.generate(empty)).toThrow(PomputinUserError);
  });
});
