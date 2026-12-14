import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { pyramidLayers } from "./sf-pyramid";
import type { Height } from "./sf-solids";
import { beam, quad } from "./sf-solids";

export type HouseKind = "gabled" | "tall" | "low" | "row" | "turret";

// Width along the street, wall height and roof height in metres.
const SIZES: Record<HouseKind, readonly [number, number, number]> = {
  gabled: [27, 38, 18],
  tall: [22, 54, 5],
  low: [32, 22, 10],
  row: [42, 32, 6],
  turret: [31, 43, 20],
};
const DEPTH = 26;

export const houseWidth = (kind: HouseKind): number => SIZES[kind][0];

export type HouseMaterials = {
  readonly wall: number;
  readonly roof: number;
  readonly trim: number;
  readonly window: number;
  readonly door: number;
  readonly stone: number;
};

/**
 * One house whose front faces `facing`. It stands level on a stone base that
 * reaches the lowest ground under it.
 */
export const houseLayers = (
  kind: HouseKind,
  [x, y]: Point,
  facing: Point,
  height: Height,
  material: HouseMaterials,
): Layer[] => {
  const [width, wall, roof] = SIZES[kind];
  const [fx, fy] = facing;
  const at = (along: number, out: number): Point => [
    x - fy * along + fx * out,
    y + fx * along + fy * out,
  ];
  const half = width / 2;
  const under = [
    at(-half, -DEPTH / 2),
    at(half, -DEPTH / 2),
    at(half, DEPTH / 2),
    at(-half, DEPTH / 2),
    at(0, 0),
  ].map(height);
  const [low, high] = [Math.min(...under), Math.max(...under)];
  const floor = high + 2;
  const eaves = floor + wall;
  const block = (
    u: number,
    v: number,
    [wide, deep]: Point,
    [bottom, top]: Point,
    part: number,
  ): Layer[] =>
    beam(
      vec3(...at(u, v), bottom),
      vec3(...at(u, v), top),
      wide,
      deep,
      part,
      vec3(fx, fy, 0),
    );
  const pane = (u: number, v: number, z: number, glass: number) =>
    quad(
      [
        vec3(...at(u - 2.5, v), z),
        vec3(...at(u + 2.5, v), z),
        vec3(...at(u + 2.5, v), z + 9),
        vec3(...at(u - 2.5, v), z + 9),
      ],
      glass,
    );
  const layers = [
    ...block(0, 0, [width + 2, DEPTH + 2], [low - 2, floor], material.stone),
    ...block(0, 0, [width, DEPTH], [floor, eaves], material.wall),
    ...block(
      width * 0.28,
      DEPTH / 2,
      [6, 2],
      [floor, floor + 12],
      material.door,
    ),
  ];
  if (kind === "gabled" || kind === "turret") {
    const ridge = eaves + roof;
    const [fl, fr, fm] = [
      vec3(...at(-half - 1, DEPTH / 2), eaves),
      vec3(...at(half + 1, DEPTH / 2), eaves),
      vec3(...at(0, DEPTH / 2), ridge),
    ];
    const [bl, br, bm] = [
      vec3(...at(-half - 1, -DEPTH / 2), eaves),
      vec3(...at(half + 1, -DEPTH / 2), eaves),
      vec3(...at(0, -DEPTH / 2), ridge),
    ];
    layers.push(
      ...quad([fl, fm, bm, bl], material.roof),
      ...quad([fm, fr, br, bm], material.roof),
      ...quad([fl, fr, fm, fm], material.trim).slice(0, 1),
      ...quad([br, bl, bm, bm], material.wall).slice(0, 1),
    );
  } else if (kind === "low") {
    layers.push(
      ...pyramidLayers(
        [
          at(-half - 2, -DEPTH / 2 - 2),
          at(half + 2, -DEPTH / 2 - 2),
          at(half + 2, DEPTH / 2 + 2),
          at(-half - 2, DEPTH / 2 + 2),
        ],
        eaves,
        eaves + roof,
        material.roof,
      ),
    );
  } else {
    layers.push(
      ...block(0, 0, [width + 4, DEPTH + 4], [eaves, eaves + 3], material.trim),
      ...block(
        0,
        0,
        [width - 4, DEPTH - 4],
        [eaves + 3, eaves + roof],
        material.roof,
      ),
    );
  }
  if (kind === "gabled" || kind === "tall" || kind === "turret") {
    layers.push(
      ...block(
        -width * 0.14,
        DEPTH / 2 + 2,
        [width * 0.5, 4],
        [floor + 8, eaves - 3],
        material.wall,
      ),
      ...block(
        -width * 0.14,
        DEPTH / 2 + 2,
        [width * 0.55, 5],
        [eaves - 3, eaves - 1],
        material.trim,
      ),
    );
    for (let z = floor + 11; z + 9 < eaves - 3; z += 15) {
      layers.push(...pane(-width * 0.14, DEPTH / 2 + 4.3, z, material.window));
    }
  } else {
    for (let u = -half + 8; u < half - 12; u += 12) {
      layers.push(...pane(u, DEPTH / 2 + 0.6, floor + 9, material.window));
    }
  }
  if (kind === "turret") {
    const u = -half;
    layers.push(
      ...block(u, DEPTH / 2, [10, 10], [floor, eaves + 6], material.wall),
      ...pyramidLayers(
        [
          at(u - 6, DEPTH / 2 - 6),
          at(u + 6, DEPTH / 2 - 6),
          at(u + 6, DEPTH / 2 + 6),
          at(u - 6, DEPTH / 2 + 6),
        ],
        eaves + 6,
        eaves + 26,
        material.roof,
      ),
    );
  }
  return layers;
};
