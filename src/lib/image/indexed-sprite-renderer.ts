import type { QuantizedPalette } from "../gif/palette-quantizer";
import { clampInt } from "../math";
import type { RgbaImage, RgbColor } from "./rgba-image";

const SQUASH_BULGE_PHASE = 0.62;

/** Uniform solid elliptical shadow drawn on transparent pixels beneath a sprite. */
interface FloorShadow {
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly color: RgbColor;
}

/**
 * Placement of a sprite on the canvas. The sprite's bottom edge spans
 * `[bottomLeftX, bottomLeftX + width)` on the row just above `bottom`, and its top edge is
 * shifted horizontally by `topShiftX` (a linear shear along the sprite's height). Optional
 * `squashBulge` widens the lower belly relative to the crown for grounded squash impact.
 * Anything outside the canvas is clipped.
 */
interface SpritePlacement {
  readonly bottomLeftX: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
  readonly topShiftX: number;
  readonly squashBulge?: number;
}

interface SpriteRow {
  readonly source: RgbaImage;
  readonly indices: Uint8Array;
  readonly y: number;
  readonly srcY: number;
  readonly rowLeft: number;
  readonly width: number;
}

/** Renders RGBA sprites into square palette-indexed canvases with alpha-aware bilinear sampling. */
export class IndexedSpriteRenderer {
  private readonly canvasSize: number;
  private readonly palette: QuantizedPalette;
  private readonly alphaThreshold: number;

  public constructor(params: {
    readonly canvasSize: number;
    readonly palette: QuantizedPalette;
    readonly alphaThreshold: number;
  }) {
    if (!Number.isInteger(params.canvasSize) || params.canvasSize <= 0) {
      throw new Error(`Invalid sprite canvas size: ${params.canvasSize}`);
    }
    this.canvasSize = params.canvasSize;
    this.palette = params.palette;
    this.alphaThreshold = params.alphaThreshold;
  }

  public createEmptyCanvas(): Uint8Array {
    const indices = new Uint8Array(this.canvasSize * this.canvasSize);
    indices.fill(this.palette.transparentIndex);
    return indices;
  }

  /** Draws a uniform solid elliptical shadow onto transparent pixels beneath an existing frame. */
  public drawFloorShadowUnderneath(indices: Uint8Array, shadow: FloorShadow): void {
    if (shadow.radiusX <= 0 || shadow.radiusY <= 0) {
      return;
    }
    const shadowIndex = this.palette.mapColor(shadow.color.r, shadow.color.g, shadow.color.b);
    const minY = clampInt(Math.floor(shadow.centerY - shadow.radiusY), 0, this.canvasSize - 1);
    const maxY = clampInt(Math.ceil(shadow.centerY + shadow.radiusY), 0, this.canvasSize - 1);
    const minX = clampInt(Math.floor(shadow.centerX - shadow.radiusX), 0, this.canvasSize - 1);
    const maxX = clampInt(Math.ceil(shadow.centerX + shadow.radiusX), 0, this.canvasSize - 1);

    for (let y = minY; y <= maxY; y += 1) {
      const dy = (y + 0.5 - shadow.centerY) / shadow.radiusY;
      const dy2 = dy * dy;
      if (dy2 > 1) {
        continue;
      }
      const rowOffset = y * this.canvasSize;
      for (let x = minX; x <= maxX; x += 1) {
        if (indices[rowOffset + x] !== this.palette.transparentIndex) {
          continue;
        }
        const dx = (x + 0.5 - shadow.centerX) / shadow.radiusX;
        if (dx * dx + dy2 <= 1) {
          indices[rowOffset + x] = shadowIndex;
        }
      }
    }
  }

  public render(source: RgbaImage, placement: SpritePlacement): Uint8Array {
    const indices = this.createEmptyCanvas();
    const top = placement.bottom - placement.height;
    const firstRow = clampInt(Math.floor(top), 0, this.canvasSize);
    const endRow = clampInt(Math.ceil(placement.bottom), 0, this.canvasSize);
    const squashBulge = placement.squashBulge ?? 0;

    for (let y = firstRow; y < endRow; y += 1) {
      const vNorm = (y + 0.5 - top) / placement.height;
      if (vNorm < 0 || vNorm >= 1) {
        continue;
      }
      const rowWidth = this.computeRowWidth(placement.width, vNorm, squashBulge);
      const bulgeOffset = (rowWidth - placement.width) / 2;
      this.renderRow({
        source,
        indices,
        y,
        srcY: vNorm * source.height - 0.5,
        rowLeft: placement.bottomLeftX + placement.topShiftX * (1 - vNorm) - bulgeOffset,
        width: rowWidth,
      });
    }
    return indices;
  }

  private computeRowWidth(baseWidth: number, vNorm: number, squashBulge: number): number {
    if (squashBulge === 0) {
      return baseWidth;
    }
    const bulgeProfile = Math.sin(Math.PI * SQUASH_BULGE_PHASE * vNorm) - SQUASH_BULGE_PHASE;
    return Math.max(1, baseWidth * (1 + squashBulge * bulgeProfile));
  }

  private renderRow(row: SpriteRow): void {
    const firstCol = clampInt(Math.floor(row.rowLeft), 0, this.canvasSize);
    const endCol = clampInt(Math.ceil(row.rowLeft + row.width), 0, this.canvasSize);
    const rowOffset = row.y * this.canvasSize;

    for (let x = firstCol; x < endCol; x += 1) {
      const uNorm = (x + 0.5 - row.rowLeft) / row.width;
      if (uNorm < 0 || uNorm >= 1) {
        continue;
      }
      row.indices[rowOffset + x] = this.sampleBilinear(
        row.source,
        uNorm * row.source.width - 0.5,
        row.srcY,
      );
    }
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
    return clampInt(Math.round(numerator / alphaSum), 0, 255);
  }

  private sampleBilinear(source: RgbaImage, srcX: number, srcY: number): number {
    const x0 = clampInt(Math.floor(srcX), 0, source.width - 1);
    const y0 = clampInt(Math.floor(srcY), 0, source.height - 1);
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
    if (alphaSum < this.alphaThreshold) {
      return this.palette.transparentIndex;
    }

    const r = this.blendPremultipliedChannel(source.data, offsets, weights, 0, alphaSum);
    const g = this.blendPremultipliedChannel(source.data, offsets, weights, 1, alphaSum);
    const b = this.blendPremultipliedChannel(source.data, offsets, weights, 2, alphaSum);
    return this.palette.mapColor(r, g, b);
  }
}
