export const MESH_ATLAS_MAX = 2048;
export const MESH_TILE_MAX = 256;
// Mirrored by `MESH_ALPHA_OPAQUE` in `scene-mesh.wgsl`.
export const MESH_ALPHA_OPAQUE = 128;
export const MESH_UV_RECORDS = 1;

const TILE_TEXTURED = 1 << 16;
const TILE_MASKED = 1 << 17;

export type MeshTile = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly masked: boolean;
};

export type MeshTexture = {
  readonly uvs: Float32Array;
  readonly atlasSize: number;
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
  tile === undefined ? 0 : tile.x + tile.y * 4096;

export const encodeTileShape = (tile: MeshTile | undefined): number =>
  tile === undefined
    ? 0
    : tile.width -
      1 +
      (tile.height - 1) * 256 +
      TILE_TEXTURED +
      (tile.masked ? TILE_MASKED : 0);

export const meshTileValid = (tile: MeshTile, atlasSize: number): boolean =>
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
  tile.x + tile.width <= atlasSize &&
  tile.y + tile.height <= atlasSize;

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
  const at = (y * texture.atlasSize + x) * 4;
  return {
    r: texture.atlas[at] ?? 0,
    g: texture.atlas[at + 1] ?? 0,
    b: texture.atlas[at + 2] ?? 0,
    a: texture.atlas[at + 3] ?? 0,
  };
};

export const srgbToLinear = (byte: number): number => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
