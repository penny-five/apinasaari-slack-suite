import { Animation, Frame, Image } from "imagescript";
import { describe, expect, it } from "vitest";
import { BounceGenerator } from "../src/commands/pomputin/bounce-generator";
import { EmojiResolver } from "../src/commands/pomputin/emoji-resolver";
import { PomputinUserError } from "../src/commands/pomputin/errors";
import { ImageDecoder, type RgbaImage } from "../src/commands/pomputin/image-decoder";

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

interface OpaqueBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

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

describe("EmojiResolver", () => {
  it("normalizes emoji names with or without colons, supports Finnish letters, and rejects invalid inputs", () => {
    expect(EmojiResolver.parseEmojiName(":VarhaSormi:")).toBe("varhasormi");
    expect(EmojiResolver.parseEmojiName("party_parrot-1")).toBe("party_parrot-1");
    expect(EmojiResolver.parseEmojiName(":setä_arkadia:")).toBe("setä_arkadia");
    expect(EmojiResolver.parseEmojiName(`:seta\u0308_arkadia:`)).toBe("setä_arkadia");
    expect(() => EmojiResolver.parseEmojiName("::")).toThrow(PomputinUserError);
    expect(() => EmojiResolver.parseEmojiName("two words")).toThrow(PomputinUserError);
    expect(() => EmojiResolver.parseEmojiName("🖕")).toThrow(PomputinUserError);
  });

  it("resolves alias chains, Unicode emoji names, and rejects missing emojis, cycles, and disallowed URLs", () => {
    const emojiMap = {
      varhasormi: "https://emoji.slack-edge.com/T123/varhasormi/abc.gif",
      setä_arkadia: "https://emoji.slack-edge.com/T123/set%C3%A4_arkadia/abc.png",
      sormi: "alias:varhasormi",
      sormi2: "alias:sormi",
      loop_a: "alias:loop_b",
      loop_b: "alias:loop_a",
      evil: "https://example.com/emoji.png",
    };

    expect(EmojiResolver.resolveUrl("sormi2", emojiMap)).toEqual({
      resolvedName: "varhasormi",
      url: "https://emoji.slack-edge.com/T123/varhasormi/abc.gif",
    });

    expect(EmojiResolver.resolveUrl("setä_arkadia", emojiMap)).toEqual({
      resolvedName: "setä_arkadia",
      url: "https://emoji.slack-edge.com/T123/set%C3%A4_arkadia/abc.png",
    });

    expect(() => EmojiResolver.resolveUrl("missing", emojiMap)).toThrow(PomputinUserError);
    expect(() => EmojiResolver.resolveUrl("loop_a", emojiMap)).toThrow(PomputinUserError);
    expect(() => EmojiResolver.resolveUrl("evil", emojiMap)).toThrow(PomputinUserError);
  });

  it("rejects oversized image downloads", async () => {
    const mockFetch: typeof fetch = async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "Content-Length": String(10 * 1024 * 1024) },
      });
    };

    const resolver = new EmojiResolver(mockFetch);
    await expect(
      resolver.fetchImageBytes("https://emoji.slack-edge.com/T123/big/big.png"),
    ).rejects.toThrow(PomputinUserError);
  });
});

describe("ImageDecoder", () => {
  it("decodes PNG, JPEG, and multi-frame GIF (first frame) into RGBA", async () => {
    const baseImage = new Image(32, 32).fill(0xff8800ff);
    const pngBytes = await baseImage.encodePNG();
    const jpegBytes = await baseImage.encodeJPEG({ quality: 90 });

    const frame1 = new Image(32, 32).fill(0x00ff00ff);
    const frame2 = new Image(32, 32).fill(0x0000ffff);
    const gifBytes = await new Animation(
      [new Frame(frame1, { duration: 40 }), new Frame(frame2, { duration: 40 })],
      { width: 32, height: 32, loopCount: Number.POSITIVE_INFINITY },
    ).encodeGIF();

    const decoder = new ImageDecoder();
    const decodedPng = await decoder.decode(pngBytes);
    expect(decodedPng.width).toBe(32);
    expect(decodedPng.height).toBe(32);
    expect(decodedPng.data[0]).toBe(255);
    expect(decodedPng.data[1]).toBe(136);
    expect(decodedPng.data[3]).toBe(255);

    const decodedJpeg = await decoder.decode(jpegBytes);
    expect(decodedJpeg.width).toBe(32);
    expect(decodedJpeg.height).toBe(32);

    const decodedGif = await decoder.decode(gifBytes);
    expect(decodedGif.width).toBe(32);
    expect(decodedGif.height).toBe(32);
    // Frame 0 is green, not frame 1's blue
    expect(decodedGif.data[1]).toBeGreaterThan(200);
    expect(decodedGif.data[2]).toBeLessThan(50);
  });

  it("rejects invalid image data with PomputinUserError", async () => {
    const decoder = new ImageDecoder();
    await expect(decoder.decode(new Uint8Array([0, 1, 2, 3, 4]))).rejects.toThrow(
      PomputinUserError,
    );
  });
});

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

      // Frame 0 is squashed wider & shorter at the bottom; frame 8 is lifted higher at apex
      expect(box0.width).toBeGreaterThan(box8.width);
      expect(box0.height).toBeLessThan(box8.height);
      expect(box0.bottom).toBe(124);
      expect(box8.bottom).toBe(104);

      // Transparent background margin around the sprite
      expect(frame0.image.bitmap[3]).toBe(0);
      expect(box0.left).toBeGreaterThan(0);
      expect(box0.top).toBeGreaterThan(0);

      // Exact mirror symmetry: frame 9 == frame 7 and frame 15 == frame 1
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
