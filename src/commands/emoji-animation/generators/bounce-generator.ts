import type { IndexedSpriteRenderer } from "../../../lib/image/indexed-sprite-renderer";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { type AnimationFrames, BaseEmojiGifGenerator } from "./base-generator";

const FLOOR_Y = 124;
const MAX_BASE_WIDTH = 86;
const MAX_BASE_HEIGHT = 86;

interface BounceKeyframe {
  readonly liftPx: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly squashBulge: number;
  readonly delayCs: number;
}

// 16-frame (620 ms) elastic bounce cycle:
// - Ground contact (frames 0–2): impact compression -> held deepest squeeze with
//   lower-belly bulge -> elastic recoil anchored on the floor.
// - Airborne arc (frames 3–15): spring push-off -> launch stretch -> constant-gravity
//   parabolic ascent & apex hang -> accelerating descent stretching into floor strike.
const BOUNCE_KEYFRAMES: readonly BounceKeyframe[] = [
  { liftPx: 0, scaleX: 1.18, scaleY: 0.84, squashBulge: 0.08, delayCs: 3 },
  { liftPx: 0, scaleX: 1.3, scaleY: 0.72, squashBulge: 0.14, delayCs: 5 },
  { liftPx: 0, scaleX: 1.2, scaleY: 0.82, squashBulge: 0.09, delayCs: 4 },
  { liftPx: 2, scaleX: 0.96, scaleY: 1.05, squashBulge: 0, delayCs: 3 },
  { liftPx: 10.5, scaleX: 0.91, scaleY: 1.11, squashBulge: 0, delayCs: 4 },
  { liftPx: 18.2, scaleX: 0.94, scaleY: 1.06, squashBulge: 0, delayCs: 4 },
  { liftPx: 24.4, scaleX: 0.97, scaleY: 1.03, squashBulge: 0, delayCs: 4 },
  { liftPx: 29, scaleX: 0.99, scaleY: 1.01, squashBulge: 0, delayCs: 4 },
  { liftPx: 32, scaleX: 1, scaleY: 1, squashBulge: 0, delayCs: 4 },
  { liftPx: 33, scaleX: 1, scaleY: 1, squashBulge: 0, delayCs: 4 },
  { liftPx: 32, scaleX: 1, scaleY: 1, squashBulge: 0, delayCs: 4 },
  { liftPx: 29, scaleX: 0.995, scaleY: 1.005, squashBulge: 0, delayCs: 4 },
  { liftPx: 24.4, scaleX: 0.98, scaleY: 1.02, squashBulge: 0, delayCs: 4 },
  { liftPx: 18.2, scaleX: 0.96, scaleY: 1.04, squashBulge: 0, delayCs: 4 },
  { liftPx: 10.5, scaleX: 0.935, scaleY: 1.065, squashBulge: 0, delayCs: 4 },
  { liftPx: 2, scaleX: 0.91, scaleY: 1.1, squashBulge: 0, delayCs: 3 },
];

export class BounceGenerator extends BaseEmojiGifGenerator {
  protected override renderFrames(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
  ): AnimationFrames {
    const canvasSize = BaseEmojiGifGenerator.CANVAS_SIZE;
    const fitScale = Math.min(MAX_BASE_WIDTH / cropped.width, MAX_BASE_HEIGHT / cropped.height);
    const baseWidth = Math.max(1, cropped.width * fitScale);
    const baseHeight = Math.max(1, cropped.height * fitScale);

    const frames = BOUNCE_KEYFRAMES.map((keyframe) => {
      const frameWidth = Math.min(canvasSize, Math.max(1, baseWidth * keyframe.scaleX));
      const frameHeight = Math.min(canvasSize, Math.max(1, baseHeight * keyframe.scaleY));
      const bottomLeftX = (canvasSize - frameWidth) / 2;
      const bottom = FLOOR_Y - keyframe.liftPx;

      return renderer.render(cropped, {
        bottomLeftX,
        bottom,
        width: frameWidth,
        height: frameHeight,
        topShiftX: 0,
        squashBulge: keyframe.squashBulge,
      });
    });

    return {
      frames,
      frameOrder: BOUNCE_KEYFRAMES.map((_keyframe, index) => {
        return index;
      }),
      frameDelaysCs: BOUNCE_KEYFRAMES.map((keyframe) => {
        return keyframe.delayCs;
      }),
    };
  }
}
