/** A tree's crown: a stretched icosahedron, without a trunk. */
import type { Tree } from "./lidar-trees";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

// A crown reaches down to this share of the tree's height; trunks are not drawn.
const CROWN_BASE = 0.2;
// The icosahedron's faces meet at 42°; squashing it widens that further.
export const LEAF_CREASE_DEGREES = 90;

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
