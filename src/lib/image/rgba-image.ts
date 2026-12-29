/** Non-premultiplied 8-bit RGB color. */
export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Decoded raster image with non-premultiplied 8-bit RGBA pixels in row-major order. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}
