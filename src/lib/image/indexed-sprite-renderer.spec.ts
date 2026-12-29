import { describe, expect, it } from "vitest";
import { PaletteQuantizer } from "../gif/palette-quantizer";
import { IndexedSpriteRenderer } from "./indexed-sprite-renderer";
import type { RgbaImage } from "./rgba-image";

const createSolidSprite = (width: number, height: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 240;
    data[i + 1] = 180;
    data[i + 2] = 40;
    data[i + 3] = 255;
  }
  return { width, height, data };
};

const measureRowSpan = (
  indices: Uint8Array,
  canvasSize: number,
  transparentIndex: number,
  y: number,
): { readonly left: number; readonly right: number; readonly width: number } => {
  let left = canvasSize;
  let right = -1;
  const rowOffset = y * canvasSize;
  for (let x = 0; x < canvasSize; x += 1) {
    if (indices[rowOffset + x] !== transparentIndex) {
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  return { left, right: right + 1, width: right >= left ? right - left + 1 : 0 };
};

describe("IndexedSpriteRenderer", () => {
  it("widens lower rows relative to the top when squashBulge is positive while staying centered", () => {
    const sprite = createSolidSprite(32, 32);
    const palette = new PaletteQuantizer(16).quantize(sprite.data);
    const renderer = new IndexedSpriteRenderer({
      canvasSize: 128,
      palette,
      alphaThreshold: 128,
    });

    const flat = renderer.render(sprite, {
      bottomLeftX: 24,
      bottom: 120,
      width: 80,
      height: 60,
      topShiftX: 0,
    });
    const bulged = renderer.render(sprite, {
      bottomLeftX: 24,
      bottom: 120,
      width: 80,
      height: 60,
      topShiftX: 0,
      squashBulge: 0.16,
    });

    const flatTop = measureRowSpan(flat, 128, palette.transparentIndex, 62);
    const flatLower = measureRowSpan(flat, 128, palette.transparentIndex, 108);
    expect(flatTop.width).toBe(flatLower.width);

    const bulgedTop = measureRowSpan(bulged, 128, palette.transparentIndex, 62);
    const bulgedLower = measureRowSpan(bulged, 128, palette.transparentIndex, 108);
    expect(bulgedLower.width).toBeGreaterThan(bulgedTop.width);
    expect(bulgedLower.width).toBeGreaterThan(flatLower.width);
    expect(bulgedTop.width).toBeLessThan(flatTop.width);

    const lowerCenter = (bulgedLower.left + bulgedLower.right) / 2;
    expect(Math.abs(lowerCenter - 64)).toBeLessThanOrEqual(1);
  });
});
