import type { IndexedSpriteRenderer } from "../../../lib/image/indexed-sprite-renderer";
import type { RgbaImage } from "../../../lib/image/rgba-image";
import { type AnimationFrames, BaseEmojiGifGenerator } from "./base-generator";

const MAX_SPRITE_SIZE = 108;
const SHAKE_FRAME_DELAY_CS = 3;

interface IntensifyKeyframe {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly shearX: number;
}

// 8-frame (240 ms) frantic shake without zoom ("intensifies" / liipaistuminen).
const INTENSIFY_KEYFRAMES: readonly IntensifyKeyframe[] = [
  { offsetX: -7, offsetY: -5, shearX: -3 },
  { offsetX: 8, offsetY: 4, shearX: 4 },
  { offsetX: -5, offsetY: 7, shearX: -2 },
  { offsetX: 6, offsetY: -7, shearX: 3 },
  { offsetX: -8, offsetY: 3, shearX: -4 },
  { offsetX: 7, offsetY: 6, shearX: 2 },
  { offsetX: -6, offsetY: -6, shearX: -3 },
  { offsetX: 5, offsetY: -3, shearX: 3 },
];

export class IntensifyGenerator extends BaseEmojiGifGenerator {
  protected override renderFrames(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
  ): AnimationFrames {
    const frames = this.renderCenteredKeyframes(
      cropped,
      renderer,
      MAX_SPRITE_SIZE,
      INTENSIFY_KEYFRAMES,
    );

    return {
      frames,
      frameOrder: INTENSIFY_KEYFRAMES.map((_keyframe, index) => {
        return index;
      }),
      frameDelaysCs: INTENSIFY_KEYFRAMES.map(() => {
        return SHAKE_FRAME_DELAY_CS;
      }),
    };
  }
}
