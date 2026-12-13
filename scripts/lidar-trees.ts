/** Trees from the vegetation returns: one crown per local high point. */
import type { HeightGrid } from "./lidar-grid";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

export type TreeOptions = {
  readonly minHeight: number;
  readonly maxHeight: number;
  readonly spacing: number;
  readonly minCover: number;
};

export type Tree = {
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly radius: number;
};

const COVER_REACH_CELLS = 2;
const MIN_RADIUS = 2;
// A crown reaches down to this share of the tree's height; trunks are not drawn.
const CROWN_BASE = 0.2;

export const findTrees = (
  { side, cell, min, canopy }: HeightGrid,
  { minHeight, maxHeight, spacing, minCover }: TreeOptions,
  allowed: (x: number, y: number, at: number) => boolean,
): Tree[] => {
  const isCanopy = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= side || j >= side) return false;
    const h = canopy[j * side + i] ?? -Infinity;
    return h >= minHeight && h <= maxHeight;
  };
  const centre = (i: number) => min + (i + 0.5) * cell;
  const candidates: number[] = [];
  for (let at = 0; at < canopy.length; at++) {
    const i = at % side;
    const j = Math.floor(at / side);
    if (isCanopy(i, j) && allowed(centre(i), centre(j), at)) {
      candidates.push(at);
    }
  }
  candidates.sort((a, b) => (canopy[b] ?? 0) - (canopy[a] ?? 0) || a - b);

  const reach = Math.ceil(spacing / 2 / cell);
  const trees: Tree[] = [];
  const buckets = new Map<string, Tree[]>();
  const bucket = (v: number) => Math.floor(v / spacing);
  const crowded = (x: number, y: number): boolean => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const near = buckets.get(
          `${String(bucket(x) + dx)},${String(bucket(y) + dy)}`,
        );
        if (near?.some((t) => Math.hypot(t.x - x, t.y - y) < spacing)) {
          return true;
        }
      }
    }
    return false;
  };
  for (const at of candidates) {
    const i = at % side;
    const j = Math.floor(at / side);
    const x = centre(i);
    const y = centre(j);
    if (crowded(x, y)) continue;
    // Wires, lamp posts and lattices are thin; a crown fills its surroundings.
    let covered = 0;
    let around = 0;
    for (let b = -COVER_REACH_CELLS; b <= COVER_REACH_CELLS; b++) {
      for (let a = -COVER_REACH_CELLS; a <= COVER_REACH_CELLS; a++) {
        around++;
        if (isCanopy(i + a, j + b)) covered++;
      }
    }
    if (covered < minCover * around) continue;
    let leafy = 0;
    for (let b = -reach; b <= reach; b++) {
      for (let a = -reach; a <= reach; a++) {
        if (Math.hypot(a, b) * cell <= spacing / 2 && isCanopy(i + a, j + b)) {
          leafy++;
        }
      }
    }
    const radius = Math.min(
      spacing / 2,
      Math.max(MIN_RADIUS, Math.sqrt((leafy * cell * cell) / Math.PI)),
    );
    const tree = { x, y, height: canopy[at] ?? 0, radius };
    trees.push(tree);
    const key = `${String(bucket(x))},${String(bucket(y))}`;
    buckets.set(key, [...(buckets.get(key) ?? []), tree]);
  }
  return trees;
};

const G = (1 + Math.sqrt(5)) / 2;
const LONG = G / Math.hypot(1, G);
const SHORT = 1 / Math.hypot(1, G);
// A unit icosahedron, its faces wound anticlockwise seen from outside.
const CORNERS = [
  [-SHORT, LONG, 0],
  [SHORT, LONG, 0],
  [-SHORT, -LONG, 0],
  [SHORT, -LONG, 0],
  [0, -SHORT, LONG],
  [0, SHORT, LONG],
  [0, -SHORT, -LONG],
  [0, SHORT, -LONG],
  [LONG, 0, -SHORT],
  [LONG, 0, SHORT],
  [-LONG, 0, -SHORT],
  [-LONG, 0, SHORT],
] as const;
const FACES = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
] as const;

export const canopyLayers = (
  { x, y, height, radius }: Tree,
  material: number,
): Layer[] => {
  const half = (height * (1 - CROWN_BASE)) / 2;
  const vertices = CORNERS.flatMap(([cx, cy, cz]) => [
    x + cx * radius,
    y + cy * radius,
    height - half + (cz / LONG) * half,
  ]);
  return FACES.map(([a, b, c]) => ({
    material,
    triangle: soupTriangle(vertices, a, b, c),
  }));
};
