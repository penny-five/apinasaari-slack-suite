import { type EncodedGifFrame, GifEncoder } from "../../../lib/gif/gif-encoder";
import { PaletteQuantizer, type QuantizedPalette } from "../../../lib/gif/palette-quantizer";
import { IndexedSpriteRenderer } from "../../../lib/image/indexed-sprite-renderer";
import { OpaqueCropper } from "../../../lib/image/opaque-cropper";
import type { RgbaImage, RgbColor } from "../../../lib/image/rgba-image";
import { EmojiAnimationUserError } from "../errors";

const MAX_SLACK_EMOJI_BYTES = 131_072;
const ALPHA_THRESHOLD = 128;
const PALETTE_COLOR_TIERS = [255, 127, 63] as const;

export interface AnimationFrames {
  /** Full-canvas palette index buffers (CANVAS_SIZE x CANVAS_SIZE). */
  readonly frames: readonly Uint8Array[];
  /** Playback order as indices into `frames`. */
  readonly frameOrder: readonly number[];
  /** Per-playback-frame delay in centiseconds, aligned with `frameOrder`. */
  readonly frameDelaysCs: readonly number[];
  /** Optional per-unique-frame local color tables (same colorTableSize as the global palette). */
  readonly framePalettes?: readonly Uint8Array[];
}

/**
 * Template for Slack-sized (128x128, <= 128 KB) animated emoji GIFs: crops the source to its
 * opaque bounds, lets the subclass render frames, and steps down the palette size until the
 * encoded GIF fits Slack's custom emoji limit.
 */
export abstract class BaseEmojiGifGenerator {
  protected static readonly CANVAS_SIZE = 128;

  private readonly encoder: GifEncoder;
  private readonly cropper: OpaqueCropper;

  public constructor() {
    this.encoder = new GifEncoder();
    this.cropper = new OpaqueCropper();
  }

  public generate(source: RgbaImage): Uint8Array {
    const cropped = this.cropper.crop(source, ALPHA_THRESHOLD) ?? this.cropper.crop(source, 1);
    if (cropped === null) {
      throw new EmojiAnimationUserError("Emojin kuva on kokonaan läpinäkyvä.");
    }

    let smallestGif: Uint8Array | null = null;
    for (const maxColors of PALETTE_COLOR_TIERS) {
      const gifBytes = this.encodeWithPalette(cropped, maxColors);
      if (smallestGif === null || gifBytes.byteLength < smallestGif.byteLength) {
        smallestGif = gifBytes;
      }
      if (gifBytes.byteLength <= MAX_SLACK_EMOJI_BYTES) {
        return gifBytes;
      }
    }

    if (smallestGif === null) {
      throw new Error("Failed to encode animated emoji GIF");
    }
    return smallestGif;
  }

  protected fitToBox(
    cropped: RgbaImage,
    maxWidth: number,
    maxHeight: number,
  ): { readonly width: number; readonly height: number } {
    const fitScale = Math.min(maxWidth / cropped.width, maxHeight / cropped.height);
    return {
      width: Math.max(1, cropped.width * fitScale),
      height: Math.max(1, cropped.height * fitScale),
    };
  }

  protected renderCenteredKeyframes(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
    maxSize: number,
    keyframes: readonly {
      readonly offsetX: number;
      readonly offsetY: number;
      readonly shearX: number;
    }[],
  ): Uint8Array[] {
    const canvasSize = BaseEmojiGifGenerator.CANVAS_SIZE;
    const { width, height } = this.fitToBox(cropped, maxSize, maxSize);
    const centerLeft = (canvasSize - width) / 2;
    const centerBottom = (canvasSize + height) / 2;

    return keyframes.map((keyframe) => {
      return renderer.render(cropped, {
        bottomLeftX: centerLeft + keyframe.offsetX,
        bottom: centerBottom + keyframe.offsetY,
        width,
        height,
        topShiftX: keyframe.shearX,
      });
    });
  }

  /** Optional extra solid colors to reserve in the GIF palette (e.g. a ground shadow). */
  protected getExtraPaletteColors(): readonly RgbColor[] {
    return [];
  }

  /** Renders every unique frame for the cropped (opaque-bounds) source image. */
  protected abstract renderFrames(
    cropped: RgbaImage,
    renderer: IndexedSpriteRenderer,
    palette: QuantizedPalette,
  ): AnimationFrames;

  private encodeWithPalette(cropped: RgbaImage, maxColors: number): Uint8Array {
    const size = BaseEmojiGifGenerator.CANVAS_SIZE;
    const palette = new PaletteQuantizer(maxColors).quantize(
      cropped.data,
      this.getExtraPaletteColors(),
    );
    const minCodeSize = GifEncoder.minCodeSizeFor(palette.colorTableSize);
    const renderer = new IndexedSpriteRenderer({
      canvasSize: size,
      palette,
      alphaThreshold: ALPHA_THRESHOLD,
    });
    const animation = this.renderFrames(cropped, renderer, palette);

    const uniqueFrames: EncodedGifFrame[] = animation.frames.map((indices, index) => {
      const localPaletteRgb = animation.framePalettes?.[index];
      const baseFrame: EncodedGifFrame = {
        left: 0,
        top: 0,
        width: size,
        height: size,
        lzwSubBlocks: this.encoder.encodeFrameLzw(indices, minCodeSize),
      };
      if (localPaletteRgb !== undefined) {
        return {
          ...baseFrame,
          localPaletteRgb,
          localColorTableSize: palette.colorTableSize,
        };
      }
      return baseFrame;
    });

    return this.encoder.assembleGif({
      width: size,
      height: size,
      paletteRgb: palette.rgb,
      colorTableSize: palette.colorTableSize,
      transparentIndex: palette.transparentIndex,
      uniqueFrames,
      frameOrder: animation.frameOrder,
      frameDelaysCs: animation.frameDelaysCs,
    });
  }
}
