import type { IndexedSpriteRenderer } from "../../../lib/image/indexed-sprite-renderer";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { clampInt } from "../../../lib/math";
import { type AnimationFrames, BaseEmojiGifGenerator } from "./base-generator";

const HOLD_DELAY_CS = 120;
const FALL_FRAME_DELAY_CS = 3;
const EMPTY_DELAY_CS = 23;

interface FallKeyframe {
  /** Top edge offset down from the resting sprite top, as a fraction of resting height. */
  readonly topFrac: number;
  /** Bottom edge position down from the resting sprite top, as a fraction of resting height (>1 sinks below the canvas). */
  readonly bottomFrac: number;
  /** Rightward slide of the bottom-left corner as a fraction of the resting sprite width. */
  readonly slideFrac: number;
  /** Extra rightward shift of the top edge as a fraction of the resting sprite width. */
  readonly shearFrac: number;
  /** Rendered content width as a fraction of the resting sprite width. */
  readonly scaleX: number;
}

// Calibrated against two reference "falling Vince McMahon" approximation GIFs
// (96x68 15-frame and 96x96 17-frame): a 1200 ms hold, 12 x 30 ms frames tipping backwards
// while sinking past the bottom edge and sliding right, and a 230 ms transparent tail.
const FALL_KEYFRAMES: readonly FallKeyframe[] = [
  { topFrac: 0, bottomFrac: 1, slideFrac: 0, shearFrac: 0, scaleX: 1 },
  { topFrac: 0.06, bottomFrac: 1.015, slideFrac: 0.06, shearFrac: 0.035, scaleX: 0.95 },
  { topFrac: 0.15, bottomFrac: 1.022, slideFrac: 0.12, shearFrac: 0.06, scaleX: 0.9 },
  { topFrac: 0.25, bottomFrac: 1.028, slideFrac: 0.17, shearFrac: 0.09, scaleX: 0.85 },
  { topFrac: 0.37, bottomFrac: 1.04, slideFrac: 0.215, shearFrac: 0.12, scaleX: 0.805 },
  { topFrac: 0.5, bottomFrac: 1.05, slideFrac: 0.255, shearFrac: 0.145, scaleX: 0.765 },
  { topFrac: 0.61, bottomFrac: 1.06, slideFrac: 0.29, shearFrac: 0.17, scaleX: 0.725 },
  { topFrac: 0.71, bottomFrac: 1.075, slideFrac: 0.325, shearFrac: 0.19, scaleX: 0.685 },
  { topFrac: 0.8, bottomFrac: 1.095, slideFrac: 0.355, shearFrac: 0.205, scaleX: 0.645 },
  { topFrac: 0.87, bottomFrac: 1.115, slideFrac: 0.39, shearFrac: 0.21, scaleX: 0.605 },
  { topFrac: 0.925, bottomFrac: 1.135, slideFrac: 0.43, shearFrac: 0.205, scaleX: 0.56 },
  { topFrac: 0.96, bottomFrac: 1.155, slideFrac: 0.47, shearFrac: 0.185, scaleX: 0.52 },
  { topFrac: 0.985, bottomFrac: 1.175, slideFrac: 0.51, shearFrac: 0.15, scaleX: 0.48 },
];

export class VinceGenerator extends BaseEmojiGifGenerator {
  protected override renderFrames(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
  ): AnimationFrames {
    const canvasSize = BaseEmojiGifGenerator.CANVAS_SIZE;
    const fitScale = Math.min(canvasSize / cropped.width, canvasSize / cropped.height);
    const baseWidth = clampInt(Math.round(cropped.width * fitScale), 1, canvasSize);
    const baseHeight = clampInt(Math.round(cropped.height * fitScale), 1, canvasSize);
    const baseLeft = Math.round((canvasSize - baseWidth) / 2);
    const baseTop = canvasSize - baseHeight;

    const fallFrames = FALL_KEYFRAMES.map((keyframe) => {
      const top = baseTop + baseHeight * keyframe.topFrac;
      const bottom = baseTop + baseHeight * keyframe.bottomFrac;
      return renderer.render(cropped, {
        bottomLeftX: baseLeft + baseWidth * keyframe.slideFrac,
        bottom,
        width: baseWidth * keyframe.scaleX,
        height: Math.max(1, bottom - top),
        topShiftX: baseWidth * keyframe.shearFrac,
      });
    });
    const frames = [...fallFrames, renderer.createEmptyCanvas()];
    const frameDelaysCs = frames.map((_frame, index) => {
      if (index === 0) {
        return HOLD_DELAY_CS;
      }
      if (index === frames.length - 1) {
        return EMPTY_DELAY_CS;
      }
      return FALL_FRAME_DELAY_CS;
    });

    return {
      frames,
      frameOrder: frames.map((_frame, index) => {
        return index;
      }),
      frameDelaysCs,
    };
  }
}
