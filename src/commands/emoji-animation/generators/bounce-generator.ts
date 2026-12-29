import type { IndexedSpriteRenderer } from "../../../lib/image/indexed-sprite-renderer";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { clampInt } from "../../../lib/math";
import { type AnimationFrames, BaseEmojiGifGenerator } from "./base-generator";

const FLOOR_Y = 124;
const MAX_BASE_WIDTH = 96;
const MAX_BASE_HEIGHT = 98;
const FRAME_DELAY_CS = 4;

interface BounceKeyframe {
  readonly liftPx: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

// Calibrated directly against the reference bouncing emoji (varhasormi: 128x128, 16 frames, 40ms/frame).
const BOUNCE_KEYFRAMES: readonly BounceKeyframe[] = [
  { liftPx: 0, scaleX: 1.24, scaleY: 0.77 },
  { liftPx: 3, scaleX: 1.07, scaleY: 0.92 },
  { liftPx: 7, scaleX: 1.02, scaleY: 0.97 },
  { liftPx: 11, scaleX: 1.01, scaleY: 0.98 },
  { liftPx: 14, scaleX: 1.0, scaleY: 0.985 },
  { liftPx: 16, scaleX: 1.0, scaleY: 0.99 },
  { liftPx: 18, scaleX: 1.0, scaleY: 1.0 },
  { liftPx: 19, scaleX: 1.0, scaleY: 1.0 },
  { liftPx: 20, scaleX: 1.0, scaleY: 1.0 },
];

const FRAME_SEQUENCE: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2, 1];

export class BounceGenerator extends BaseEmojiGifGenerator {
  protected override renderFrames(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
  ): AnimationFrames {
    const canvasSize = BaseEmojiGifGenerator.CANVAS_SIZE;
    const fitScale = Math.min(MAX_BASE_WIDTH / cropped.width, MAX_BASE_HEIGHT / cropped.height);
    const baseWidth = Math.max(1, Math.round(cropped.width * fitScale));
    const baseHeight = Math.max(1, Math.round(cropped.height * fitScale));

    const frames = BOUNCE_KEYFRAMES.map((keyframe) => {
      const frameWidth = clampInt(Math.round(baseWidth * keyframe.scaleX), 1, canvasSize);
      const frameHeight = clampInt(Math.round(baseHeight * keyframe.scaleY), 1, canvasSize);
      const left = clampInt(Math.round((canvasSize - frameWidth) / 2), 0, canvasSize - frameWidth);
      const top = clampInt(FLOOR_Y - keyframe.liftPx - frameHeight, 0, canvasSize - frameHeight);

      return renderer.render(cropped, {
        bottomLeftX: left,
        bottom: top + frameHeight,
        width: frameWidth,
        height: frameHeight,
        topShiftX: 0,
      });
    });

    return {
      frames,
      frameOrder: FRAME_SEQUENCE,
      frameDelaysCs: FRAME_SEQUENCE.map(() => {
        return FRAME_DELAY_CS;
      }),
    };
  }
}
