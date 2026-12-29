const HASH_TABLE_SIZE = 8192;
const HASH_MASK = HASH_TABLE_SIZE - 1;
const MAX_LZW_CODE = 4096;
const MAX_SUB_BLOCK_SIZE = 255;

export interface EncodedGifFrame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly lzwSubBlocks: Uint8Array;
}

interface GifAssembleOptions {
  readonly width: number;
  readonly height: number;
  readonly paletteRgb: Uint8Array;
  readonly colorTableSize: number;
  readonly transparentIndex: number;
  readonly delayCs: number;
  readonly uniqueFrames: readonly EncodedGifFrame[];
  readonly frameOrder: readonly number[];
}

interface BitStreamWriter {
  readonly emit: (code: number, codeSize: number) => void;
  readonly finish: () => Uint8Array;
}

const computeMinCodeSize = (colorTableSize: number): number => {
  let bits = 2;
  while (1 << bits < colorTableSize) {
    bits += 1;
  }
  return bits;
};

const packSubBlocks = (rawBytes: Uint8Array, rawLength: number): Uint8Array => {
  const fullBlocks = Math.floor(rawLength / MAX_SUB_BLOCK_SIZE);
  const remainder = rawLength % MAX_SUB_BLOCK_SIZE;
  const totalSize = rawLength + fullBlocks + (remainder > 0 ? 1 : 0) + 1;
  const packed = new Uint8Array(totalSize);

  let readPos = 0;
  let writePos = 0;

  while (readPos < rawLength) {
    const chunkLength = Math.min(MAX_SUB_BLOCK_SIZE, rawLength - readPos);
    packed[writePos] = chunkLength;
    writePos += 1;
    packed.set(rawBytes.subarray(readPos, readPos + chunkLength), writePos);
    readPos += chunkLength;
    writePos += chunkLength;
  }

  packed[writePos] = 0;
  return packed;
};

const createBitStreamWriter = (capacity: number): BitStreamWriter => {
  const rawBuffer = new Uint8Array(capacity);
  let rawPos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code: number, codeSize: number): void => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      rawBuffer[rawPos] = bitBuf & 0xff;
      rawPos += 1;
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  const finish = (): Uint8Array => {
    if (bitCount > 0) {
      rawBuffer[rawPos] = bitBuf & 0xff;
      rawPos += 1;
    }
    return packSubBlocks(rawBuffer, rawPos);
  };

  return { emit, finish };
};

const writeUint16LE = (out: Uint8Array, offset: number, value: number): void => {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >> 8) & 0xff;
};

const writeHeaderAndPalette = (out: Uint8Array, options: GifAssembleOptions): number => {
  out.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  writeUint16LE(out, 6, options.width);
  writeUint16LE(out, 8, options.height);

  const gctSizeField = Math.max(0, Math.round(Math.log2(options.colorTableSize)) - 1);
  out[10] = 0x80 | 0x70 | (gctSizeField & 0x07);
  out[11] = options.transparentIndex & 0xff;
  out[12] = 0;

  const paletteBytes = options.colorTableSize * 3;
  out.set(options.paletteRgb.subarray(0, paletteBytes), 13);
  let pos = 13 + paletteBytes;

  // NETSCAPE2.0 Application Extension (infinite loop = 0)
  out.set(
    [
      0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03,
      0x01, 0x00, 0x00, 0x00,
    ],
    pos,
  );
  pos += 19;

  return pos;
};

const writeFrameBlock = (
  out: Uint8Array,
  startPos: number,
  frame: EncodedGifFrame,
  transparentIndex: number,
  delayCs: number,
  minCodeSize: number,
): number => {
  let pos = startPos;

  // Graphic Control Extension: disposal = 2 (restore to background), transparent flag = 1
  out[pos] = 0x21;
  out[pos + 1] = 0xf9;
  out[pos + 2] = 0x04;
  out[pos + 3] = (2 << 2) | 1;
  writeUint16LE(out, pos + 4, delayCs);
  out[pos + 6] = transparentIndex & 0xff;
  out[pos + 7] = 0x00;
  pos += 8;

  // Image Descriptor
  out[pos] = 0x2c;
  writeUint16LE(out, pos + 1, frame.left);
  writeUint16LE(out, pos + 3, frame.top);
  writeUint16LE(out, pos + 5, frame.width);
  writeUint16LE(out, pos + 7, frame.height);
  out[pos + 9] = 0x00;
  pos += 10;

  out[pos] = minCodeSize;
  pos += 1;
  out.set(frame.lzwSubBlocks, pos);
  pos += frame.lzwSubBlocks.byteLength;

  return pos;
};

export class GifEncoder {
  private readonly hashTable: Int32Array;

  public constructor() {
    this.hashTable = new Int32Array(HASH_TABLE_SIZE);
  }

  public static minCodeSizeFor(colorTableSize: number): number {
    return computeMinCodeSize(colorTableSize);
  }

  public encodeFrameLzw(indices: Uint8Array, minCodeSize: number): Uint8Array {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let nextCode = eoiCode + 1;
    let codeSize = minCodeSize + 1;

    const writer = createBitStreamWriter(Math.max(64, indices.length * 2 + 16));
    this.hashTable.fill(-1);
    writer.emit(clearCode, codeSize);

    if (indices.length === 0) {
      writer.emit(eoiCode, codeSize);
      return writer.finish();
    }

    let prefix = indices[0] ?? 0;

    for (let i = 1; i < indices.length; i += 1) {
      const symbol = indices[i] ?? 0;
      const match = this.findOrInsert((prefix << 8) | symbol, nextCode);
      if (match !== -1) {
        prefix = match;
        continue;
      }

      writer.emit(prefix, codeSize);
      if (nextCode < MAX_LZW_CODE) {
        if (nextCode === 1 << codeSize && codeSize < 12) {
          codeSize += 1;
        }
        nextCode += 1;
      } else {
        writer.emit(clearCode, codeSize);
        this.hashTable.fill(-1);
        nextCode = eoiCode + 1;
        codeSize = minCodeSize + 1;
      }
      prefix = symbol;
    }

    writer.emit(prefix, codeSize);
    writer.emit(eoiCode, codeSize);
    return writer.finish();
  }

  public static assembleGif(options: GifAssembleOptions): Uint8Array {
    const minCodeSize = computeMinCodeSize(options.colorTableSize);
    const headerAndPaletteSize = 13 + options.colorTableSize * 3 + 19;
    let framesByteLength = 0;

    for (const frameIndex of options.frameOrder) {
      const frame = options.uniqueFrames[frameIndex];
      if (frame === undefined) {
        throw new Error(`Invalid GIF frame index: ${frameIndex}`);
      }
      framesByteLength += 8 + 10 + 1 + frame.lzwSubBlocks.byteLength;
    }

    const out = new Uint8Array(headerAndPaletteSize + framesByteLength + 1);
    let pos = writeHeaderAndPalette(out, options);

    for (const frameIndex of options.frameOrder) {
      const frame = options.uniqueFrames[frameIndex];
      if (frame === undefined) {
        throw new Error(`Invalid GIF frame index: ${frameIndex}`);
      }
      pos = writeFrameBlock(
        out,
        pos,
        frame,
        options.transparentIndex,
        options.delayCs,
        minCodeSize,
      );
    }

    out[pos] = 0x3b;
    return out;
  }

  private findOrInsert(key: number, nextCode: number): number {
    let slot = ((key * 2_654_435_761) >>> 19) & HASH_MASK;
    while (true) {
      const entry = this.hashTable[slot] ?? -1;
      if (entry === -1) {
        if (nextCode < MAX_LZW_CODE) {
          this.hashTable[slot] = (key << 12) | nextCode;
        }
        return -1;
      }
      if (entry >>> 12 === key) {
        return entry & 0xfff;
      }
      slot = (slot + 1) & HASH_MASK;
    }
  }
}
