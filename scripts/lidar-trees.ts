/** Trees from the vegetation returns: one per local high point. */
import type { HeightGrid } from "./lidar-grid";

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
