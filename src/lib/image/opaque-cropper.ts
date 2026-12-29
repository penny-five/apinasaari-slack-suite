import type { RgbaImage } from "./rgba-image";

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

/** Crops an image to the bounding box of its sufficiently opaque pixels. */
export class OpaqueCropper {
  /** Returns the cropped image, or `null` when no pixel reaches `minAlpha`. */
  public crop(image: RgbaImage, minAlpha: number): RgbaImage | null {
    const bounds = this.findOpaqueBounds(image, minAlpha);
    if (bounds === null) {
      return null;
    }
    return this.cropImage(image, bounds);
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

    if (maxX < minX) {
      return null;
    }
    return { minX, maxX };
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
}
