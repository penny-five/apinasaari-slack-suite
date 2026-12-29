import type { RgbColor } from "../image/rgba-image";

const HISTOGRAM_SIZE = 32_768;
const ALPHA_THRESHOLD = 128;

interface ColorBucket {
  readonly key: number;
  readonly count: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

interface ColorBox {
  readonly buckets: readonly ColorBucket[];
  readonly totalCount: number;
  readonly maxRange: number;
  readonly widestChannel: 0 | 1 | 2;
}

interface HistogramData {
  readonly counts: Uint32Array;
  readonly sumR: Uint32Array;
  readonly sumG: Uint32Array;
  readonly sumB: Uint32Array;
}

export interface QuantizedPalette {
  readonly rgb: Uint8Array;
  readonly colorTableSize: number;
  readonly transparentIndex: number;
  readonly mapColor: (r: number, g: number, b: number) => number;
}

export class PaletteQuantizer {
  private readonly maxOpaqueColors: number;

  public constructor(maxOpaqueColors: number) {
    this.maxOpaqueColors = Math.max(1, Math.min(255, maxOpaqueColors));
  }

  public quantize(rgba: Uint8Array, extraColors: readonly RgbColor[] = []): QuantizedPalette {
    const buckets = this.collectBuckets(rgba);
    if (buckets.length === 0) {
      return { rgb: new Uint8Array(6), colorTableSize: 2, transparentIndex: 1, mapColor: () => 0 };
    }

    const maxBoxes = Math.max(1, this.maxOpaqueColors - extraColors.length);
    const boxes: ColorBox[] = [this.buildColorBox(buckets)];
    while (boxes.length < maxBoxes) {
      const targetIndex = this.pickBestBoxIndex(boxes);
      if (targetIndex === -1) {
        break;
      }
      const target = boxes[targetIndex];
      const split = target !== undefined ? this.splitBox(target) : null;
      if (split === null) {
        break;
      }
      boxes.splice(targetIndex, 1, split[0], split[1]);
    }

    return this.buildPaletteFromBoxes(boxes, extraColors);
  }

  private bucketKey(r: number, g: number, b: number): number {
    return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  }

  private channelOf(bucket: ColorBucket, channel: 0 | 1 | 2): number {
    if (channel === 0) {
      return bucket.r;
    }
    if (channel === 1) {
      return bucket.g;
    }
    return bucket.b;
  }

  private buildColorBox(buckets: readonly ColorBucket[]): ColorBox {
    let minR = 255;
    let maxR = 0;
    let minG = 255;
    let maxG = 0;
    let minB = 255;
    let maxB = 0;
    let totalCount = 0;

    for (const bucket of buckets) {
      totalCount += bucket.count;
      minR = Math.min(minR, bucket.r);
      maxR = Math.max(maxR, bucket.r);
      minG = Math.min(minG, bucket.g);
      maxG = Math.max(maxG, bucket.g);
      minB = Math.min(minB, bucket.b);
      maxB = Math.max(maxB, bucket.b);
    }

    const rangeR = maxR - minR;
    const rangeG = maxG - minG;
    const rangeB = maxB - minB;

    if (rangeG >= rangeR && rangeG >= rangeB) {
      return { buckets, totalCount, maxRange: rangeG, widestChannel: 1 };
    }
    if (rangeR >= rangeB) {
      return { buckets, totalCount, maxRange: rangeR, widestChannel: 0 };
    }
    return { buckets, totalCount, maxRange: rangeB, widestChannel: 2 };
  }

  private splitBox(box: ColorBox): readonly [ColorBox, ColorBox] | null {
    if (box.buckets.length < 2) {
      return null;
    }

    const channel = box.widestChannel;
    const sorted = [...box.buckets].sort((a, b) => {
      return this.channelOf(a, channel) - this.channelOf(b, channel);
    });

    const halfCount = box.totalCount / 2;
    let running = 0;
    let splitIndex = 1;

    for (let i = 0; i < sorted.length - 1; i += 1) {
      const item = sorted[i];
      if (item !== undefined) {
        running += item.count;
      }
      if (running >= halfCount) {
        splitIndex = Math.max(1, i + 1);
        break;
      }
    }

    return [
      this.buildColorBox(sorted.slice(0, splitIndex)),
      this.buildColorBox(sorted.slice(splitIndex)),
    ];
  }

  private pickBestBoxIndex(boxes: readonly ColorBox[]): number {
    let bestIndex = -1;
    let bestScore = -1;

    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (box === undefined || box.buckets.length < 2 || box.maxRange === 0) {
        continue;
      }
      const score = box.maxRange * Math.log2(box.totalCount + 1);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    return bestIndex;
  }

  private computeColorTableSize(requiredEntries: number): number {
    let size = 2;
    while (size < requiredEntries && size < 256) {
      size <<= 1;
    }
    return size;
  }

  private accumulateHistogram(rgba: Uint8Array): HistogramData {
    const counts = new Uint32Array(HISTOGRAM_SIZE);
    const sumR = new Uint32Array(HISTOGRAM_SIZE);
    const sumG = new Uint32Array(HISTOGRAM_SIZE);
    const sumB = new Uint32Array(HISTOGRAM_SIZE);

    for (let i = 0; i < rgba.length; i += 4) {
      if ((rgba[i + 3] ?? 0) < ALPHA_THRESHOLD) {
        continue;
      }
      const r = rgba[i] ?? 0;
      const g = rgba[i + 1] ?? 0;
      const b = rgba[i + 2] ?? 0;
      const key = this.bucketKey(r, g, b);
      counts[key] = (counts[key] ?? 0) + 1;
      sumR[key] = (sumR[key] ?? 0) + r;
      sumG[key] = (sumG[key] ?? 0) + g;
      sumB[key] = (sumB[key] ?? 0) + b;
    }

    return { counts, sumR, sumG, sumB };
  }

  private collectBuckets(rgba: Uint8Array): ColorBucket[] {
    const hist = this.accumulateHistogram(rgba);
    const buckets: ColorBucket[] = [];

    for (let key = 0; key < HISTOGRAM_SIZE; key += 1) {
      const count = hist.counts[key] ?? 0;
      if (count === 0) {
        continue;
      }
      buckets.push({
        key,
        count,
        r: Math.round((hist.sumR[key] ?? 0) / count),
        g: Math.round((hist.sumG[key] ?? 0) / count),
        b: Math.round((hist.sumB[key] ?? 0) / count),
      });
    }

    return buckets;
  }

  private computeBoxMeanRgb(box: ColorBox): readonly [number, number, number] {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    for (const bucket of box.buckets) {
      sumR += bucket.r * bucket.count;
      sumG += bucket.g * bucket.count;
      sumB += bucket.b * bucket.count;
    }

    return [
      Math.round(sumR / box.totalCount),
      Math.round(sumG / box.totalCount),
      Math.round(sumB / box.totalCount),
    ];
  }

  private findNearestPaletteIndex(
    r: number,
    g: number,
    b: number,
    rgb: Uint8Array,
    opaqueCount: number,
  ): number {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let i = 0; i < opaqueCount; i += 1) {
      const offset = i * 3;
      const dr = r - (rgb[offset] ?? 0);
      const dg = g - (rgb[offset + 1] ?? 0);
      const db = b - (rgb[offset + 2] ?? 0);
      const distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }

    return bestIndex;
  }

  private buildPaletteFromBoxes(
    boxes: readonly ColorBox[],
    extraColors: readonly RgbColor[],
  ): QuantizedPalette {
    const opaqueCount = boxes.length + extraColors.length;
    const colorTableSize = this.computeColorTableSize(opaqueCount + 1);
    const transparentIndex = colorTableSize - 1;
    const rgb = new Uint8Array(colorTableSize * 3);
    const lut = new Int16Array(HISTOGRAM_SIZE);
    lut.fill(-1);

    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (box === undefined) {
        continue;
      }
      rgb.set(this.computeBoxMeanRgb(box), i * 3);
      for (const bucket of box.buckets) {
        lut[bucket.key] = i;
      }
    }
    for (let i = 0; i < extraColors.length; i += 1) {
      const color = extraColors[i];
      if (color === undefined) {
        continue;
      }
      rgb.set([color.r, color.g, color.b], (boxes.length + i) * 3);
    }

    const mapColor = (r: number, g: number, b: number): number => {
      const key = this.bucketKey(r, g, b);
      const cached = lut[key] ?? -1;
      if (cached !== -1) {
        return cached;
      }
      const nearest = this.findNearestPaletteIndex(r, g, b, rgb, opaqueCount);
      lut[key] = nearest;
      return nearest;
    };

    return { rgb, colorTableSize, transparentIndex, mapColor };
  }
}
