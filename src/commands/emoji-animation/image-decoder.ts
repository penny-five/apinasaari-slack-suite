import { Image, LimitError } from "imagescript";
import type { RgbaImage } from "../../lib/image/rgba-image";
import { EmojiAnimationUserError } from "./errors";

const DEFAULT_MAX_DIMENSION = 2048;

export class ImageDecoder {
  private readonly maxDimension: number;

  public constructor(maxDimension = DEFAULT_MAX_DIMENSION) {
    this.maxDimension = maxDimension;
  }

  public async decode(bytes: Uint8Array): Promise<RgbaImage> {
    let decoded: Image;
    try {
      decoded = await Image.decode(bytes, {
        maxPixels: this.maxDimension * this.maxDimension,
      });
    } catch (error) {
      if (error instanceof LimitError) {
        throw new EmojiAnimationUserError(
          `Emojin kuva ylittää tuetun enimmäiskoon (${this.maxDimension}×${this.maxDimension}).`,
        );
      }
      throw new EmojiAnimationUserError(
        "Emojin kuvaformaatti ei ole tuettu tai kuva on vioittunut.",
      );
    }

    if (
      decoded.width <= 0 ||
      decoded.height <= 0 ||
      decoded.width > this.maxDimension ||
      decoded.height > this.maxDimension
    ) {
      throw new EmojiAnimationUserError(
        `Emojin kuvan mitat (${decoded.width}×${decoded.height}) ylittävät tuetun enimmäiskoon (${this.maxDimension}×${this.maxDimension}).`,
      );
    }

    const bitmap = decoded.bitmap;
    const data = new Uint8Array(bitmap.buffer, bitmap.byteOffset, bitmap.byteLength);

    return {
      width: decoded.width,
      height: decoded.height,
      data,
    };
  }
}
