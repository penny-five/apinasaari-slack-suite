import { PomputinUserError } from "./errors";
import { type EncodedGifFrame, GifEncoder } from "./gif-encoder";
import type { RgbaImage } from "./image-decoder";
import { PaletteQuantizer, type QuantizedPalette } from "./quantizer";

const CANVAS_SIZE = 128;
const FLOOR_Y = 124;
const MAX_BASE_WIDTH = 96;
const MAX_BASE_HEIGHT = 98;
const FRAME_DELAY_CS = 4;
const MAX_SLACK_EMOJI_BYTES = 131_072;
const ALPHA_THRESHOLD = 128;
const PALETTE_COLOR_TIERS = [255, 127, 63] as const;

interface BounceKeyframe {
  readonly liftPx: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

interface CropRect {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

interface RowSpan {
  readonly minX: number;
  readonly maxX: number;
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

export class BounceGenerator {
  private readonly encoder: GifEncoder;

  public constructor() {
    this.encoder = new GifEncoder();
  }

  public generate(source: RgbaImage): Uint8Array {
    const bounds =
      this.findOpaqueBounds(source, ALPHA_THRESHOLD) ?? this.findOpaqueBounds(source, 1);
    if (bounds === null) {
      throw new PomputinUserError("Emojin kuva on kokonaan läpinäkyvä.");
    }

    const cropped = this.cropImage(source, bounds);
    const fitScale = Math.min(MAX_BASE_WIDTH / cropped.width, MAX_BASE_HEIGHT / cropped.height);
    const baseWidth = Math.max(1, Math.round(cropped.width * fitScale));
    const baseHeight = Math.max(1, Math.round(cropped.height * fitScale));

    let smallestGif: Uint8Array | null = null;
    for (const maxColors of PALETTE_COLOR_TIERS) {
      const gifBytes = this.encodeWithPalette(cropped, baseWidth, baseHeight, maxColors);
      if (smallestGif === null || gifBytes.byteLength < smallestGif.byteLength) {
        smallestGif = gifBytes;
      }
      if (gifBytes.byteLength <= MAX_SLACK_EMOJI_BYTES) {
        return gifBytes;
      }
    }

    if (smallestGif === null) {
      throw new Error("Failed to encode bouncing GIF");
    }
    return smallestGif;
  }

  private encodeWithPalette(
    cropped: RgbaImage,
    baseWidth: number,
    baseHeight: number,
    maxColors: number,
  ): Uint8Array {
    const palette = new PaletteQuantizer(maxColors).quantize(cropped.data);
    const minCodeSize = GifEncoder.minCodeSizeFor(palette.colorTableSize);
    const uniqueFrames: EncodedGifFrame[] = [];

    for (const keyframe of BOUNCE_KEYFRAMES) {
      const frameWidth = this.clampInt(Math.round(baseWidth * keyframe.scaleX), 1, CANVAS_SIZE);
      const frameHeight = this.clampInt(Math.round(baseHeight * keyframe.scaleY), 1, CANVAS_SIZE);
      const left = this.clampInt(
        Math.round((CANVAS_SIZE - frameWidth) / 2),
        0,
        CANVAS_SIZE - frameWidth,
      );
      const bottom = FLOOR_Y - keyframe.liftPx;
      const top = this.clampInt(bottom - frameHeight, 0, CANVAS_SIZE - frameHeight);

      const indices = this.renderFullCanvasFrame({
        source: cropped,
        left,
        top,
        targetWidth: frameWidth,
        targetHeight: frameHeight,
        palette,
      });
      const lzwSubBlocks = this.encoder.encodeFrameLzw(indices, minCodeSize);

      uniqueFrames.push({
        left: 0,
        top: 0,
        width: CANVAS_SIZE,
        height: CANVAS_SIZE,
        lzwSubBlocks,
      });
    }

    return this.encoder.assembleGif({
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      paletteRgb: palette.rgb,
      colorTableSize: palette.colorTableSize,
      transparentIndex: palette.transparentIndex,
      delayCs: FRAME_DELAY_CS,
      uniqueFrames,
      frameOrder: FRAME_SEQUENCE,
    });
  }

  private clampInt(value: number, min: number, max: number): number {
    if (value < min) {
      return min;
    }
    if (value > max) {
      return max;
    }
    return value;
  }

  private scanRowOpaqueSpan(image: RgbaImage, y: number, minAlpha: number): RowSpan | null {
    let minX = image.width;
    let maxX = -1;
    const rowOffset = y * image.width * 4;

    for (let x = 0; x < image.width; x += 1) {
      if ((image.data[rowOffset + x * 4 + 3] ?? 0) < minAlpha) {
        continue;
      }
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }

    return maxX >= minX ? { minX, maxX } : null;
  }

  private findOpaqueBounds(image: RgbaImage, minAlpha: number): CropRect | null {
    let minX = image.width;
    let minY = image.height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < image.height; y += 1) {
      const span = this.scanRowOpaqueSpan(image, y, minAlpha);
      if (span === null) {
        continue;
      }
      minX = Math.min(minX, span.minX);
      maxX = Math.max(maxX, span.maxX);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    if (maxX < minX || maxY < minY) {
      return null;
    }
    return { minX, minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  }

  private cropImage(image: RgbaImage, rect: CropRect): RgbaImage {
    if (
      rect.minX === 0 &&
      rect.minY === 0 &&
      rect.width === image.width &&
      rect.height === image.height
    ) {
      return image;
    }

    const out = new Uint8Array(rect.width * rect.height * 4);
    for (let y = 0; y < rect.height; y += 1) {
      const srcStart = ((rect.minY + y) * image.width + rect.minX) * 4;
      out.set(image.data.subarray(srcStart, srcStart + rect.width * 4), y * rect.width * 4);
    }
    return { width: rect.width, height: rect.height, data: out };
  }

  private blendPremultipliedChannel(
    data: Uint8Array,
    offsets: readonly [number, number, number, number],
    weights: readonly [number, number, number, number],
    channelOffset: number,
    alphaSum: number,
  ): number {
    const numerator =
      weights[0] * (data[offsets[0] + channelOffset] ?? 0) +
      weights[1] * (data[offsets[1] + channelOffset] ?? 0) +
      weights[2] * (data[offsets[2] + channelOffset] ?? 0) +
      weights[3] * (data[offsets[3] + channelOffset] ?? 0);
    return this.clampInt(Math.round(numerator / alphaSum), 0, 255);
  }

  private sampleBilinearIndexed(
    source: RgbaImage,
    srcX: number,
    srcY: number,
    palette: QuantizedPalette,
  ): number {
    const x0 = this.clampInt(Math.floor(srcX), 0, source.width - 1);
    const y0 = this.clampInt(Math.floor(srcY), 0, source.height - 1);
    const x1 = Math.min(x0 + 1, source.width - 1);
    const y1 = Math.min(y0 + 1, source.height - 1);

    const fx = srcX - x0;
    const fy = srcY - y0;
    const offsets: readonly [number, number, number, number] = [
      (y0 * source.width + x0) * 4,
      (y0 * source.width + x1) * 4,
      (y1 * source.width + x0) * 4,
      (y1 * source.width + x1) * 4,
    ];
    const weights: readonly [number, number, number, number] = [
      (1 - fx) * (1 - fy) * (source.data[offsets[0] + 3] ?? 0),
      fx * (1 - fy) * (source.data[offsets[1] + 3] ?? 0),
      (1 - fx) * fy * (source.data[offsets[2] + 3] ?? 0),
      fx * fy * (source.data[offsets[3] + 3] ?? 0),
    ];

    const alphaSum = weights[0] + weights[1] + weights[2] + weights[3];
    if (alphaSum < ALPHA_THRESHOLD) {
      return palette.transparentIndex;
    }

    const r = this.blendPremultipliedChannel(source.data, offsets, weights, 0, alphaSum);
    const g = this.blendPremultipliedChannel(source.data, offsets, weights, 1, alphaSum);
    const b = this.blendPremultipliedChannel(source.data, offsets, weights, 2, alphaSum);
    return palette.mapColor(r, g, b);
  }

  private renderFullCanvasFrame(params: {
    readonly source: RgbaImage;
    readonly left: number;
    readonly top: number;
    readonly targetWidth: number;
    readonly targetHeight: number;
    readonly palette: QuantizedPalette;
  }): Uint8Array {
    const indices = new Uint8Array(CANVAS_SIZE * CANVAS_SIZE);
    indices.fill(params.palette.transparentIndex);

    const scaleX = params.source.width / params.targetWidth;
    const scaleY = params.source.height / params.targetHeight;

    for (let y = 0; y < params.targetHeight; y += 1) {
      const srcY = (y + 0.5) * scaleY - 0.5;
      const dstRowOffset = (params.top + y) * CANVAS_SIZE + params.left;
      for (let x = 0; x < params.targetWidth; x += 1) {
        const srcX = (x + 0.5) * scaleX - 0.5;
        indices[dstRowOffset + x] = this.sampleBilinearIndexed(
          params.source,
          srcX,
          srcY,
          params.palette,
        );
      }
    }
    return indices;
  }
}
