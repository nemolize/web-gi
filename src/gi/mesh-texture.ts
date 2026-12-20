import { srgbToLinear } from "@/gi/tone";

export const MESH_ATLAS_MAX = 2048;
export const MESH_TILE_MAX = 256;
const TILE_ORIGIN_STRIDE = 4096;
const TILE_SHAPE_STRIDE = MESH_TILE_MAX;
// Mirrored by `MESH_ALPHA_OPAQUE` in `scene-mesh-texture.wgsl`.
export const MESH_ALPHA_OPAQUE = 128;

const GPU_TILE_TEXTURED = 1 << 16;
const GPU_TILE_MASKED = 1 << 17;

export type MeshTile = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly masked: boolean;
};

export type MeshTexture = {
  readonly uvs: Float32Array;
  readonly atlasSide: number;
  readonly atlas: Uint8Array;
  readonly tiles: readonly (MeshTile | undefined)[];
};

export type Texel = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};

/**
 * Three atlas bytes per float, so every lane stays an exact integer below
 * 2^24 and no texel can turn into a NaN on the GPU.
 */
export const atlasFloatCount = (bytes: number): number => Math.ceil(bytes / 3);

export const packAtlasBytes = (atlas: Uint8Array): Float32Array => {
  const out = new Float32Array(atlasFloatCount(atlas.length));
  for (let i = 0; i < atlas.length; i++) {
    const at = Math.floor(i / 3);
    out[at] = (out[at] ?? 0) + (atlas[i] ?? 0) * 2 ** (8 * (i % 3));
  }
  return out;
};

export const unpackAtlasByte = (floats: Float32Array, offset: number): number =>
  Math.floor((floats[Math.floor(offset / 3)] ?? 0) / 2 ** (8 * (offset % 3))) &
  255;

export const encodeTileOrigin = (tile: MeshTile | undefined): number =>
  tile === undefined ? 0 : tile.x + tile.y * TILE_ORIGIN_STRIDE;

export const encodeTileShape = (tile: MeshTile | undefined): number =>
  tile === undefined
    ? 0
    : tile.width -
      1 +
      (tile.height - 1) * TILE_SHAPE_STRIDE +
      GPU_TILE_TEXTURED +
      (tile.masked ? GPU_TILE_MASKED : 0);

export const meshTileValid = (tile: MeshTile, atlasSide: number): boolean =>
  Number.isInteger(tile.x) &&
  Number.isInteger(tile.y) &&
  Number.isInteger(tile.width) &&
  Number.isInteger(tile.height) &&
  tile.x >= 0 &&
  tile.y >= 0 &&
  tile.width >= 1 &&
  tile.height >= 1 &&
  tile.width <= MESH_TILE_MAX &&
  tile.height <= MESH_TILE_MAX &&
  tile.x + tile.width <= atlasSide &&
  tile.y + tile.height <= atlasSide;

export const sampleMeshTexel = (
  texture: MeshTexture,
  tile: MeshTile,
  u: number,
  v: number,
): Texel => {
  const fu = u - Math.floor(u);
  const fv = 1 - v - Math.floor(1 - v);
  const x = tile.x + Math.min(Math.floor(fu * tile.width), tile.width - 1);
  const y = tile.y + Math.min(Math.floor(fv * tile.height), tile.height - 1);
  const at = (y * texture.atlasSide + x) * 4;
  return {
    r: texture.atlas[at] ?? 0,
    g: texture.atlas[at + 1] ?? 0,
    b: texture.atlas[at + 2] ?? 0,
    a: texture.atlas[at + 3] ?? 0,
  };
};

/** `r`, `g`, `b` in linear light 0..1; `a` in atlas byte units, unrounded. */
export type FilteredTexel = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};

const wrap = (index: number, size: number): number =>
  ((index % size) + size) % size;

/** Bilinear lookup that repeats inside the tile; mirrors `meshTexelTaps`. */
export const sampleMeshTexelBilinear = (
  texture: MeshTexture,
  tile: MeshTile,
  u: number,
  v: number,
): FilteredTexel => {
  const px = (u - Math.floor(u)) * tile.width - 0.5;
  const py = (1 - v - Math.floor(1 - v)) * tile.height - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const wx = px - x0;
  const wy = py - y0;
  const xs = [wrap(x0, tile.width), wrap(x0 + 1, tile.width)] as const;
  const ys = [wrap(y0, tile.height), wrap(y0 + 1, tile.height)] as const;
  const weights = [
    (1 - wx) * (1 - wy),
    wx * (1 - wy),
    (1 - wx) * wy,
    wx * wy,
  ] as const;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  [ys[0], ys[0], ys[1], ys[1]].forEach((y, i) => {
    const x = xs[i % 2] ?? 0;
    const weight = weights[i] ?? 0;
    const at = ((tile.y + (y ?? 0)) * texture.atlasSide + tile.x + x) * 4;
    r += weight * srgbToLinear((texture.atlas[at] ?? 0) / 255);
    g += weight * srgbToLinear((texture.atlas[at + 1] ?? 0) / 255);
    b += weight * srgbToLinear((texture.atlas[at + 2] ?? 0) / 255);
    a += weight * (texture.atlas[at + 3] ?? 0);
  });
  return { r, g, b, a };
};
