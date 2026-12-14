import type { Terrain } from "./sf-terrain";

export type RasterExtent = {
  readonly pixelWest: number;
  readonly pixelNorth: number;
  readonly spacing: number;
  readonly size: number;
};

const TAG = {
  width: 256,
  height: 257,
  bits: 258,
  compression: 259,
  samples: 277,
  tileWidth: 322,
  tileHeight: 323,
  tileOffsets: 324,
  sampleFormat: 339,
  pixelScale: 33550,
  tiepoint: 33922,
} as const;
const SHORT = 3;
const LONG = 4;
const DOUBLE = 12;
const NO_DATA_BELOW = -100;
const NO_DATA_ABOVE = 1000;

const readTags = (view: DataView): Map<number, number[]> => {
  if (view.getUint16(0) !== 0x4949 || view.getUint16(2, true) !== 42) {
    throw new Error("Expected a little-endian TIFF");
  }
  const directory = view.getUint32(4, true);
  const tags = new Map<number, number[]>();
  for (let i = 0; i < view.getUint16(directory, true); i++) {
    const entry = directory + 2 + i * 12;
    const type = view.getUint16(entry + 2, true);
    const size =
      type === SHORT ? 2 : type === LONG ? 4 : type === DOUBLE ? 8 : 0;
    if (size === 0) continue;
    const count = view.getUint32(entry + 4, true);
    const start =
      size * count <= 4 ? entry + 8 : view.getUint32(entry + 8, true);
    tags.set(
      view.getUint16(entry, true),
      Array.from({ length: count }, (_, n) => {
        const at = start + n * size;
        if (type === SHORT) return view.getUint16(at, true);
        if (type === LONG) return view.getUint32(at, true);
        return view.getFloat64(at, true);
      }),
    );
  }
  return tags;
};

export const readElevation = (
  bytes: Uint8Array,
  expected: RasterExtent,
): Terrain => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags = readTags(view);
  const require = (tag: number, value: number, what: string): void => {
    if (tags.get(tag)?.[0] !== value) {
      throw new Error(`Unexpected elevation raster ${what}`);
    }
  };
  const { pixelWest, pixelNorth, spacing, size } = expected;
  require(TAG.width, size, "width");
  require(TAG.height, size, "height");
  require(TAG.bits, 32, "bit depth");
  require(TAG.sampleFormat, 3, "sample format");
  require(TAG.compression, 1, "compression");
  require(TAG.samples, 1, "band count");
  const [scaleX, scaleY] = tags.get(TAG.pixelScale) ?? [];
  const [, , , x, y] = tags.get(TAG.tiepoint) ?? [];
  if (
    scaleX !== spacing ||
    scaleY !== spacing ||
    x !== pixelWest ||
    y !== pixelNorth
  ) {
    throw new Error("Unexpected elevation raster position or spacing");
  }
  const tileWidth = tags.get(TAG.tileWidth)?.[0] ?? 0;
  const tileHeight = tags.get(TAG.tileHeight)?.[0] ?? 0;
  const offsets = tags.get(TAG.tileOffsets) ?? [];
  const columns = Math.ceil(size / tileWidth);
  if (offsets.length !== columns * Math.ceil(size / tileHeight)) {
    throw new Error("Unexpected elevation raster tiles");
  }

  const heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const tile =
        Math.floor(row / tileHeight) * columns + Math.floor(column / tileWidth);
      const at =
        (offsets[tile] ?? 0) +
        ((row % tileHeight) * tileWidth + (column % tileWidth)) * 4;
      const height = view.getFloat32(at, true);
      if (!(height > NO_DATA_BELOW && height < NO_DATA_ABOVE)) {
        throw new Error("Elevation raster has a no-data cell");
      }
      heights[(size - 1 - row) * size + column] = height;
    }
  }
  return {
    west: pixelWest + spacing / 2,
    south: pixelNorth - spacing * (size - 0.5),
    spacing,
    size,
    heights,
  };
};
