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

const wrap = (index: number, size: number): number =>
  ((index % size) + size) % size;

type Tap = { readonly at: number; readonly weight: number };

/** Mirrors `meshTexelTaps` in the shader. */
const bilinearTaps = (
  texture: MeshTexture,
  tile: MeshTile,
  u: number,
  v: number,
): readonly Tap[] => {
  const px = (u - Math.floor(u)) * tile.width - 0.5;
  const py = (1 - v - Math.floor(1 - v)) * tile.height - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const wx = px - x0;
  const wy = py - y0;
  return [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([dx = 0, dy = 0]) => ({
    at:
      ((tile.y + wrap(y0 + dy, tile.height)) * texture.atlasSide +
        tile.x +
        wrap(x0 + dx, tile.width)) *
      4,
    weight: (dx === 0 ? 1 - wx : wx) * (dy === 0 ? 1 - wy : wy),
  }));
};

/** Blended alpha in atlas byte units (0..255), unrounded. */
export const sampleMeshAlphaBilinear = (
  texture: MeshTexture,
  tile: MeshTile,
  u: number,
  v: number,
): number =>
  bilinearTaps(texture, tile, u, v).reduce(
    (sum, { at, weight }) => sum + weight * (texture.atlas[at + 3] ?? 0),
    0,
  );

export type LinearColour = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
};

/** Linear light, alpha-weighted so no transparent texel colours a cutout edge. */
export const sampleMeshColourBilinear = (
  texture: MeshTexture,
  tile: MeshTile,
  u: number,
  v: number,
): LinearColour => {
  const taps = bilinearTaps(texture, tile, u, v).map(({ at, weight }) => ({
    at,
    weight: weight * ((texture.atlas[at + 3] ?? 0) / 255),
  }));
  const total = taps.reduce((sum, { weight }) => sum + weight, 0);
  const plain = total <= 1e-6;
  const used = plain ? bilinearTaps(texture, tile, u, v) : taps;
  const scale = plain ? 1 : 1 / total;
  const channel = (offset: number): number =>
    used.reduce(
      (sum, { at, weight }) =>
        sum +
        weight * scale * srgbToLinear((texture.atlas[at + offset] ?? 0) / 255),
      0,
    );
  return { r: channel(0), g: channel(1), b: channel(2) };
};
