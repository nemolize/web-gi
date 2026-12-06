import type { MeshTile } from "@/gi/mesh-texture";
import { MESH_ATLAS_MAX, MESH_TILE_MAX } from "@/gi/mesh-texture";
import { linearToSrgb, srgbToLinear } from "@/gi/tone";

export const COLOUR_TILE_SIDE = 128;
export const MASKED_TILE_SIDE = MESH_TILE_MAX;

export type SourceImage = {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
};

export type AtlasSource = {
  readonly colour: SourceImage;
  readonly mask?: SourceImage;
};

export type BuiltAtlas = {
  readonly atlasSide: number;
  readonly atlas: Uint8Array;
  readonly tiles: readonly (MeshTile | undefined)[];
};

const linearToSrgbByte = (linear: number): number =>
  Math.round(Math.min(1, Math.max(0, linearToSrgb(linear))) * 255);

const LINEAR_OF_BYTE = Float32Array.from({ length: 256 }, (_, i) =>
  srgbToLinear(i / 255),
);

export const downscale = (
  image: SourceImage,
  width: number,
  height: number,
): SourceImage => {
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * image.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * image.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * image.width) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const at = (sy * image.width + sx) * 4;
          r += LINEAR_OF_BYTE[image.rgba[at] ?? 0] ?? 0;
          g += LINEAR_OF_BYTE[image.rgba[at + 1] ?? 0] ?? 0;
          b += LINEAR_OF_BYTE[image.rgba[at + 2] ?? 0] ?? 0;
          a += image.rgba[at + 3] ?? 0;
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      out.set(
        [
          linearToSrgbByte(r / n),
          linearToSrgbByte(g / n),
          linearToSrgbByte(b / n),
          Math.round(a / n),
        ],
        (y * width + x) * 4,
      );
    }
  }
  return { width, height, rgba: out };
};

const fitSide = (source: SourceImage, limit: number): [number, number] => {
  const scale = Math.min(1, limit / Math.max(source.width, source.height));
  return [
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  ];
};

type Prepared = {
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly masked: boolean;
  readonly rgba: Uint8Array;
};

const prepare = (source: AtlasSource, index: number): Prepared => {
  const masked = source.mask !== undefined;
  const { mask } = source;
  const sizing =
    mask !== undefined &&
    mask.width * mask.height > source.colour.width * source.colour.height
      ? mask
      : source.colour;
  const [width, height] = fitSide(
    sizing,
    masked ? MASKED_TILE_SIDE : COLOUR_TILE_SIDE,
  );
  const colour = downscale(source.colour, width, height).rgba;
  if (mask !== undefined) {
    const maskTexels = downscale(mask, width, height).rgba;
    for (let i = 0; i < width * height; i++) {
      colour[i * 4 + 3] = maskTexels[i * 4 + 3] ?? 0;
    }
  } else {
    for (let i = 0; i < width * height; i++) colour[i * 4 + 3] = 255;
  }
  return { index, width, height, masked, rgba: colour };
};

const shelves = (
  tiles: readonly Prepared[],
  side: number,
): Map<number, { x: number; y: number }> | undefined => {
  const placed = new Map<number, { x: number; y: number }>();
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const tile of tiles) {
    if (x + tile.width > side) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    if (y + tile.height > side || tile.width > side) return undefined;
    placed.set(tile.index, { x, y });
    x += tile.width;
    rowHeight = Math.max(rowHeight, tile.height);
  }
  return placed;
};

export const buildAtlas = (
  sources: readonly (AtlasSource | undefined)[],
): BuiltAtlas => {
  const prepared = sources.flatMap((source, index) =>
    source === undefined ? [] : [prepare(source, index)],
  );
  prepared.sort((a, b) => b.height - a.height || a.index - b.index);
  let atlasSide = 64;
  let placed = shelves(prepared, atlasSide);
  while (placed === undefined) {
    if (atlasSide >= MESH_ATLAS_MAX) {
      throw new Error(
        `The textures do not fit a ${String(MESH_ATLAS_MAX)} x ${String(MESH_ATLAS_MAX)} atlas`,
      );
    }
    atlasSide *= 2;
    placed = shelves(prepared, atlasSide);
  }
  const atlas = new Uint8Array(atlasSide * atlasSide * 4);
  const tiles: (MeshTile | undefined)[] = sources.map(() => undefined);
  for (const tile of prepared) {
    const at = placed.get(tile.index);
    if (at === undefined) throw new Error("A tile lost its place");
    for (let row = 0; row < tile.height; row++) {
      atlas.set(
        tile.rgba.subarray(row * tile.width * 4, (row + 1) * tile.width * 4),
        ((at.y + row) * atlasSide + at.x) * 4,
      );
    }
    tiles[tile.index] = {
      x: at.x,
      y: at.y,
      width: tile.width,
      height: tile.height,
      masked: tile.masked,
    };
  }
  return { atlasSide, atlas, tiles };
};
