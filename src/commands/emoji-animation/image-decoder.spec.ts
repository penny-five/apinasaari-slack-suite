import { Animation, Frame, Image } from "imagescript";
import { describe, expect, it } from "vitest";
import { EmojiAnimationUserError } from "./errors";
import { ImageDecoder } from "./image-decoder";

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

  it("rejects invalid image data with EmojiAnimationUserError", async () => {
    const decoder = new ImageDecoder();
    await expect(decoder.decode(new Uint8Array([0, 1, 2, 3, 4]))).rejects.toThrow(
      EmojiAnimationUserError,
    );
  });
});
