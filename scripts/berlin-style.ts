import type { MeshMaterial } from "@/gi/mesh";
import type { MeshTexture, MeshTile } from "@/gi/mesh-texture";

import type { Rgb } from "./plateau-mesh";
import { cityMaterial } from "./plateau-mesh";
import type { TiledLayer } from "./roof-tiles";
import { roofTile } from "./roof-tiles";
import {
  FACADE_METRES,
  TILE_SIDE,
  WINDOW_STYLES,
  windowTiles,
} from "./window-tiles";

// The colours are invented; the sources have none (ADR 0009).
const WALLS: readonly Rgb[] = [
  [0.72, 0.6, 0.4],
  [0.66, 0.4, 0.16],
  [0.62, 0.28, 0.2],
  [0.36, 0.48, 0.32],
  [0.34, 0.45, 0.58],
  [0.6, 0.56, 0.48],
];
const ROOFS: readonly Rgb[] = [
  [0.46, 0.15, 0.07],
  [0.27, 0.08, 0.05],
  [0.13, 0.17, 0.23],
];
const FLAT_ROOFS: readonly Rgb[] = [
  [0.27, 0.27, 0.27],
  [0.45, 0.4, 0.33],
];
const LEAVES: readonly Rgb[] = [
  [0.07, 0.16, 0.03],
  [0.13, 0.22, 0.04],
  [0.04, 0.11, 0.04],
];

type Roles = {
  readonly wall: number;
  readonly roof: number;
  readonly tiled: number;
};

const hash = (text: string): number =>
  [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/**
 * The styled materials, placed after `first` others: which id each role takes
 * for a building, and the materials and texture that draw them.
 */
export const berlinStyle = (first: number) => {
  const walls = first;
  const roofs = walls + WALLS.length * WINDOW_STYLES;
  const flats = roofs + ROOFS.length;
  const leaves = flats + FLAT_ROOFS.length;

  // Eaves run level, so `u` follows the wall and `v` counts storeys from the ground.
  const wallUvs = (
    { triangle: { corners: c } }: TiledLayer,
    [ax, ay]: readonly [number, number],
  ) => {
    const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = c;
    const nx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0);
    const ny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
    const length = Math.hypot(nx, ny) || 1;
    return [0, 3, 6].flatMap((i) => [
      (((c[i + 1] ?? 0) - ay) * nx - ((c[i] ?? 0) - ax) * ny) /
        length /
        FACADE_METRES.width,
      (c[i + 2] ?? 0) / FACADE_METRES.height,
    ]);
  };

  const building = (
    layers: readonly TiledLayer[],
    id: string,
    anchor: readonly [number, number],
    { wall, roof, tiled }: Roles,
  ): TiledLayer[] => {
    const h = hash(id);
    const window = (h >>> 9) % WINDOW_STYLES;
    const painted = walls + (h % WALLS.length) * WINDOW_STYLES + window;
    return layers.map((layer) => {
      if (layer.material === wall) {
        return {
          material: painted,
          triangle: layer.triangle,
          uv: wallUvs(layer, anchor),
        };
      }
      if (layer.material === tiled) {
        return { ...layer, material: roofs + ((h >>> 3) % ROOFS.length) };
      }
      if (layer.material === roof) {
        return { ...layer, material: flats + ((h >>> 5) % FLAT_ROOFS.length) };
      }
      return layer;
    });
  };

  const paint = (base: readonly MeshMaterial[], layers: TiledLayer[]) => {
    if (base.length !== first) {
      throw new Error("The styled materials do not follow the base ones");
    }
    const roofTiles = roofTile();
    const windows = windowTiles();
    // Four tiles fill the atlas: the roof's, then one per window style.
    const pictures = [roofTiles, ...windows];
    if (pictures.length > 4) throw new Error("The atlas holds four tiles");
    const corner = (i: number) => ({
      x: (i % 2) * TILE_SIDE,
      y: Math.floor(i / 2) * TILE_SIDE,
    });
    const atlasSide = 2 * TILE_SIDE;
    const atlas = new Uint8Array(atlasSide * atlasSide * 4);
    pictures.forEach((picture, i) => {
      const { x, y } = corner(i);
      for (let row = 0; row < TILE_SIDE; row++) {
        atlas.set(
          picture.pixels.subarray(
            row * TILE_SIDE * 4,
            (row + 1) * TILE_SIDE * 4,
          ),
          ((y + row) * atlasSide + x) * 4,
        );
      }
    });
    // A tile darkens its material on average, so the material is brighter.
    const under = ([r, g, b]: Rgb, mean: number) =>
      cityMaterial([
        Math.min(1, r / mean),
        Math.min(1, g / mean),
        Math.min(1, b / mean),
      ]);
    const materials = [
      ...base,
      ...WALLS.flatMap((colour) =>
        windows.map(({ meanLinear }) => under(colour, meanLinear)),
      ),
      ...ROOFS.map((colour) => under(colour, roofTiles.meanLinear)),
      ...FLAT_ROOFS.map(cityMaterial),
      ...LEAVES.map(cityMaterial),
    ];
    const uvs = new Float32Array(layers.length * 6);
    layers.forEach(({ uv }, t) => {
      if (uv !== undefined) uvs.set(uv, t * 6);
    });
    const tile = (i: number): MeshTile => ({
      ...corner(i),
      width: TILE_SIDE,
      height: TILE_SIDE,
      masked: false,
    });
    const texture: MeshTexture = {
      uvs,
      atlasSide,
      atlas,
      tiles: materials.map((_, m) => {
        if (m >= walls && m < roofs) {
          return tile(1 + ((m - walls) % WINDOW_STYLES));
        }
        return m >= roofs && m < flats ? tile(0) : undefined;
      }),
    };
    return { materials, texture };
  };

  return {
    building,
    paint,
    leaf: (i: number) => leaves + (i % LEAVES.length),
    isWall: (m: number) => m >= walls && m < roofs,
    isLeaf: (m: number) => m >= leaves,
  };
};
