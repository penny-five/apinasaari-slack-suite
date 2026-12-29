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

  it("draws a uniform elliptical floor shadow strictly underneath opaque sprite pixels", () => {
    const sprite = createSolidSprite(32, 32);
    const shadowColor = { r: 14, g: 16, b: 20 };
    const palette = new PaletteQuantizer(16).quantize(sprite.data, [shadowColor]);
    const renderer = new IndexedSpriteRenderer({
      canvasSize: 128,
      palette,
      alphaThreshold: 128,
    });

    const indices = renderer.render(sprite, {
      bottomLeftX: 48,
      bottom: 118,
      width: 32,
      height: 32,
      topShiftX: 0,
    });
    const spriteIndex = indices[110 * 128 + 64];
    renderer.drawFloorShadowUnderneath(indices, {
      centerX: 64,
      centerY: 119,
      radiusX: 30,
      radiusY: 4.5,
      color: shadowColor,
    });

    const shadowIndex = palette.mapColor(shadowColor.r, shadowColor.g, shadowColor.b);
    expect(shadowIndex).not.toBe(spriteIndex);
    // Sprite pixel overlapping the shadow ellipse must remain untouched.
    expect(indices[117 * 128 + 64]).toBe(spriteIndex);
    // Transparent pixels inside the shadow ellipse below the sprite receive the solid shadow color.
    expect(indices[121 * 128 + 64]).toBe(shadowIndex);
    expect(indices[121 * 128 + 65]).toBe(shadowIndex);
    // Pixels outside the ellipse stay transparent.
    expect(indices[121 * 128 + 20]).toBe(palette.transparentIndex);
  });
});
