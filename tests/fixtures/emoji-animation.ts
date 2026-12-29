import type { Frame } from "imagescript";
import type { RgbaImage } from "../../src/lib/image/rgba-image";

export interface OpaqueBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/** Bounding box (canvas coordinates, right/bottom exclusive) of all non-transparent pixels. */
export const getOpaqueBounds = (frame: Frame): OpaqueBox | null => {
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

  if (right < left || bottom < top) {
    return null;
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

/** Deterministic high-entropy opaque image, used to stress the GIF size budget. */
export const createNoisySprite = (width: number, height: number): RgbaImage => {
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

/** Fully opaque gradient image with no transparent margins. */
export const createFullBleedSprite = (width: number, height: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = Math.min(255, x * 2);
      data[offset + 1] = Math.min(255, y * 2);
      data[offset + 2] = 60;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
};
