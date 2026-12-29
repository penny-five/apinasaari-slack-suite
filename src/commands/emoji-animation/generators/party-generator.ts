import type { QuantizedPalette } from "../../../lib/gif/palette-quantizer";
import type { IndexedSpriteRenderer } from "../../../lib/image/indexed-sprite-renderer";
import type { RgbaImage, RgbColor } from "../../../lib/image/rgba-image";
import { clampInt } from "../../../lib/math";
import { type AnimationFrames, BaseEmojiGifGenerator } from "./base-generator";

const MAX_SPRITE_SIZE = 104;
const PARTY_FRAME_DELAY_CS = 5;
const TINT_STRENGTH = 0.72;

interface PartyKeyframe {
  readonly tint: RgbColor;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly shearX: number;
}

// 10-frame (500 ms) party-parrot rainbow cycle with a playful bobbing groove.
const PARTY_KEYFRAMES: readonly PartyKeyframe[] = [
  { tint: { r: 255, g: 107, b: 107 }, offsetX: -5, offsetY: 2, shearX: -5 },
  { tint: { r: 255, g: 169, b: 77 }, offsetX: -3, offsetY: -3, shearX: -3 },
  { tint: { r: 255, g: 224, b: 102 }, offsetX: 0, offsetY: -5, shearX: 0 },
  { tint: { r: 140, g: 233, b: 154 }, offsetX: 3, offsetY: -3, shearX: 3 },
  { tint: { r: 99, g: 230, b: 190 }, offsetX: 5, offsetY: 2, shearX: 5 },
  { tint: { r: 102, g: 217, b: 232 }, offsetX: 4, offsetY: 5, shearX: 3 },
  { tint: { r: 116, g: 192, b: 252 }, offsetX: 1, offsetY: 6, shearX: 0 },
  { tint: { r: 145, g: 167, b: 255 }, offsetX: -2, offsetY: 5, shearX: -3 },
  { tint: { r: 218, g: 119, b: 242 }, offsetX: -4, offsetY: 4, shearX: -4 },
  { tint: { r: 247, g: 131, b: 172 }, offsetX: -5, offsetY: 3, shearX: -5 },
];

export class PartyGenerator extends BaseEmojiGifGenerator {
  protected override renderFrames(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
    palette: QuantizedPalette,
  ): AnimationFrames {
    const frames = this.renderCenteredKeyframes(
      cropped,
      renderer,
      MAX_SPRITE_SIZE,
      PARTY_KEYFRAMES,
    );

    const framePalettes = PARTY_KEYFRAMES.map((keyframe) => {
      return this.tintPalette(palette, keyframe.tint);
    });

    return {
      frames,
      frameOrder: PARTY_KEYFRAMES.map((_keyframe, index) => {
        return index;
      }),
      frameDelaysCs: PARTY_KEYFRAMES.map(() => {
        return PARTY_FRAME_DELAY_CS;
      }),
      framePalettes,
    };
  }

  private tintPalette(palette: QuantizedPalette, tint: RgbColor): Uint8Array {
    const out = new Uint8Array(palette.rgb.length);
    for (let i = 0; i < palette.colorTableSize; i += 1) {
      const offset = i * 3;
      const r = palette.rgb[offset] ?? 0;
      const g = palette.rgb[offset + 1] ?? 0;
      const b = palette.rgb[offset + 2] ?? 0;

      if (i === palette.transparentIndex) {
        out[offset] = r;
        out[offset + 1] = g;
        out[offset + 2] = b;
        continue;
      }

      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const shade = 0.25 + 0.85 * luminance;
      const tintedR = Math.min(255, tint.r * shade);
      const tintedG = Math.min(255, tint.g * shade);
      const tintedB = Math.min(255, tint.b * shade);

      out[offset] = clampInt(Math.round(r * (1 - TINT_STRENGTH) + tintedR * TINT_STRENGTH), 0, 255);
      out[offset + 1] = clampInt(
        Math.round(g * (1 - TINT_STRENGTH) + tintedG * TINT_STRENGTH),
        0,
        255,
      );
      out[offset + 2] = clampInt(
        Math.round(b * (1 - TINT_STRENGTH) + tintedB * TINT_STRENGTH),
        0,
        255,
      );
    }
    return out;
  }
}
