import type { MeshMaterial } from "@/gi/mesh";
import type { MeshTexture } from "@/gi/mesh-texture";
import { MESH_TILE_MAX } from "@/gi/mesh-texture";
import { srgbToLinear } from "@/gi/tone";

import type { Vertex } from "./citygml";
import { newellAreaVector } from "./facet";
import type { Layer, Rgb } from "./plateau-mesh";
import { cityMaterial } from "./plateau-mesh";

const ATLAS_SIDE = MESH_TILE_MAX;
const ROOF_TILES_PER_SIDE = 8;
const ROOF_TILE_TEXELS = ATLAS_SIDE / ROOF_TILES_PER_SIDE;
// About four times a real tile (ADR 0007).
export const ROOF_TILE_METRES = 1.25;
// Steeper faces are gables and dormer sides.
const TILED_PITCH_DEGREES = { min: 10, max: 78 };
// The pattern's look, chosen by eye.
const OVERLAP_SHADOW = { from: 0.86, factor: 0.55 };
const JOINT_FACTOR = 0.6;

export type TiledLayer = Layer & { readonly uv?: readonly number[] };

const texelBrightness = (x: number, y: number): number => {
  const row = Math.floor(y / ROOF_TILE_TEXELS);
  const shifted = (x + (row % 2) * (ROOF_TILE_TEXELS / 2)) % ATLAS_SIDE;
  const column = Math.floor(shifted / ROOF_TILE_TEXELS);
  const shade = ((row * 37 + column * 61) % 97) / 97;
  const across = ((shifted % ROOF_TILE_TEXELS) + 0.5) / ROOF_TILE_TEXELS;
  const down = ((y % ROOF_TILE_TEXELS) + 0.5) / ROOF_TILE_TEXELS;
  let value =
    (0.8 + 0.2 * shade) *
    (0.72 + 0.28 * Math.sin(Math.PI * across)) *
    (0.85 + 0.15 * down);
  if (down > OVERLAP_SHADOW.from) value *= OVERLAP_SHADOW.factor;
  if (shifted % ROOF_TILE_TEXELS === 0) value *= JOINT_FACTOR;
  return Math.min(1, value + 0.08);
};

export const roofTileAtlas = () => {
  const atlas = new Uint8Array(ATLAS_SIDE * ATLAS_SIDE * 4);
  let sum = 0;
  for (let y = 0; y < ATLAS_SIDE; y++) {
    for (let x = 0; x < ATLAS_SIDE; x++) {
      const byte = Math.round(texelBrightness(x, y) * 255);
      sum += srgbToLinear(byte / 255);
      atlas.set([byte, byte, byte, 255], (y * ATLAS_SIDE + x) * 4);
    }
  }
  return { atlas, meanLinear: sum / (ATLAS_SIDE * ATLAS_SIDE) };
};

// One frame per polygon leaves no seam in it; measuring from a nearby `anchor`
// keeps neighbouring planes of almost one slope in step.
export const tileRoofPolygon = (
  layers: readonly Layer[],
  ring: readonly Vertex[],
  anchor: readonly [number, number],
  tiled: number,
): TiledLayer[] => {
  const [nx, ny, nz] = newellAreaVector(ring);
  const flat = Math.hypot(nx, ny);
  const pitch = (Math.atan2(flat, Math.abs(nz)) * 180) / Math.PI;
  const { min, max } = TILED_PITCH_DEGREES;
  if (!(pitch >= min && pitch <= max)) return [...layers];

  const length = Math.hypot(flat, nz);
  const windingSign = nz < 0 ? -1 : 1;
  const along = [
    (-ny * windingSign) / flat,
    (nx * windingSign) / flat,
  ] as const;
  const up = [
    (-nx * nz) / (flat * length),
    (-ny * nz) / (flat * length),
    flat / length,
  ] as const;
  const repeat = ROOF_TILE_METRES * ROOF_TILES_PER_SIDE;
  return layers.map(({ triangle }) => ({
    material: tiled,
    triangle,
    uv: [0, 3, 6].flatMap((i) => {
      const x = (triangle.corners[i] ?? 0) - anchor[0];
      const y = (triangle.corners[i + 1] ?? 0) - anchor[1];
      const z = triangle.corners[i + 2] ?? 0;
      return [
        (x * along[0] + y * along[1]) / repeat,
        (x * up[0] + y * up[1] + z * up[2]) / repeat,
      ];
    }),
  }));
};

/**
 * The materials and texture that draw the tiles: `tiled` averages to `albedo`
 * once the pattern has darkened it.
 */
export const roofTileTexture = (
  layers: readonly TiledLayer[],
  materials: readonly MeshMaterial[],
  tiled: number,
  [r, g, b]: Rgb,
): { materials: MeshMaterial[]; texture: MeshTexture } => {
  const uvs = new Float32Array(layers.length * 6);
  layers.forEach(({ uv }, t) => {
    if (uv !== undefined) uvs.set(uv, t * 6);
  });
  const { atlas, meanLinear } = roofTileAtlas();
  const tile = {
    x: 0,
    y: 0,
    width: ATLAS_SIDE,
    height: ATLAS_SIDE,
    masked: false,
  };
  return {
    materials: materials.map((material, i) =>
      i === tiled
        ? cityMaterial([r / meanLinear, g / meanLinear, b / meanLinear])
        : material,
    ),
    texture: {
      uvs,
      atlasSide: ATLAS_SIDE,
      atlas,
      tiles: materials.map((_, i) => (i === tiled ? tile : undefined)),
    },
  };
};
