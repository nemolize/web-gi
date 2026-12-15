import { clipTriangle } from "./plateau-clip";
import type { ObjMesh } from "./plateau-obj";

export type Piece = {
  readonly mesh: ObjMesh;
  readonly triangles: readonly number[];
  readonly min: readonly [number, number];
  readonly max: readonly [number, number];
};

// PLATEAU OBJ axes: x east, y north, z up, in metres.
export type Rect = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

export const rectAround = (
  x: number,
  y: number,
  halfX: number,
  halfY: number = halfX,
): Rect => ({
  minX: x - halfX,
  maxX: x + halfX,
  minY: y - halfY,
  maxY: y + halfY,
});

export const rectHas = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY;

export const connectedPieces = (mesh: ObjMesh): Piece[] => {
  const parent = new Int32Array(mesh.vertices.length / 3).map((_, i) => i);
  const find = (v: number): number => {
    let root = v;
    while ((parent[root] ?? root) !== root) root = parent[root] ?? root;
    for (let next = v; next !== root;) {
      const up = parent[next] ?? root;
      parent[next] = root;
      next = up;
    }
    return root;
  };
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const first = find(mesh.triangles[t] ?? 0);
    parent[find(mesh.triangles[t + 1] ?? 0)] = first;
    parent[find(mesh.triangles[t + 2] ?? 0)] = first;
  }
  const byRoot = new Map<number, number[]>();
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const root = find(mesh.triangles[t] ?? 0);
    const list = byRoot.get(root) ?? [];
    list.push(
      mesh.triangles[t] ?? 0,
      mesh.triangles[t + 1] ?? 0,
      mesh.triangles[t + 2] ?? 0,
    );
    byRoot.set(root, list);
  }
  return Array.from(byRoot.values(), (triangles) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const v of triangles) {
      const x = mesh.vertices[v * 3] ?? 0;
      const y = mesh.vertices[v * 3 + 1] ?? 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    return { mesh, triangles, min: [minX, minY], max: [maxX, maxY] };
  });
};

const centreOf = (piece: Piece): readonly [number, number] => [
  (piece.min[0] + piece.max[0]) / 2,
  (piece.min[1] + piece.max[1]) / 2,
];

export const isLargeInBox = (
  piece: Piece,
  box: Rect,
  minBboxArea: number,
): boolean => {
  const [x, y] = centreOf(piece);
  const area = (piece.max[0] - piece.min[0]) * (piece.max[1] - piece.min[1]);
  return rectHas(box, x, y) && area >= minBboxArea;
};

export type ChosenBuilding = { readonly piece: Piece; readonly lod: 1 | 2 };

export const chooseBuildings = (
  lod1: readonly Piece[],
  lod2: readonly Piece[],
  extent: Rect,
  detail: Rect,
): ChosenBuilding[] => {
  const detailed = lod2.filter((piece) => {
    const [x, y] = centreOf(piece);
    return rectHas(extent, x, y) && rectHas(detail, x, y);
  });
  const covered = (x: number, y: number): boolean =>
    detailed.some(
      ({ min, max }) =>
        x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1],
    );
  const coarse = lod1.filter((piece) => {
    const [x, y] = centreOf(piece);
    if (!rectHas(extent, x, y)) return false;
    return !rectHas(detail, x, y) || !covered(x, y);
  });
  return [
    ...detailed.map((piece): ChosenBuilding => ({ piece, lod: 2 })),
    ...coarse.map((piece): ChosenBuilding => ({ piece, lod: 1 })),
  ];
};

export type SoupTriangle = {
  readonly corners: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  readonly up: number;
};

export const soupTriangle = (
  vertices: readonly number[],
  a: number,
  b: number,
  c: number,
): SoupTriangle => {
  const at = (v: number, axis: number): number => vertices[v * 3 + axis] ?? 0;
  const corners = [
    at(a, 0),
    at(a, 1),
    at(a, 2),
    at(b, 0),
    at(b, 1),
    at(b, 2),
    at(c, 0),
    at(c, 1),
    at(c, 2),
  ] as const;
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = corners;
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  return { corners, up: length === 0 ? 0 : nz / length };
};

export const trianglesWithin = (
  mesh: ObjMesh,
  extent: Rect,
): SoupTriangle[] => {
  const out: SoupTriangle[] = [];
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const triangle = soupTriangle(
      mesh.vertices,
      mesh.triangles[t] ?? 0,
      mesh.triangles[t + 1] ?? 0,
      mesh.triangles[t + 2] ?? 0,
    );
    const k = triangle.corners;
    const outside =
      Math.max(k[0], k[3], k[6]) < extent.minX ||
      Math.min(k[0], k[3], k[6]) > extent.maxX ||
      Math.max(k[1], k[4], k[7]) < extent.minY ||
      Math.min(k[1], k[4], k[7]) > extent.maxY;
    if (!outside) out.push(...clipTriangle(triangle, extent));
  }
  return out;
};

export const pieceTriangles = (piece: Piece): SoupTriangle[] => {
  const out: SoupTriangle[] = [];
  for (let t = 0; t < piece.triangles.length; t += 3) {
    out.push(
      soupTriangle(
        piece.mesh.vertices,
        piece.triangles[t] ?? 0,
        piece.triangles[t + 1] ?? 0,
        piece.triangles[t + 2] ?? 0,
      ),
    );
  }
  return out;
};

export type Placement = {
  readonly originX: number;
  readonly originY: number;
  readonly unitsPerMetre: number;
  readonly groundY: number;
  readonly centreXZ: number;
};

// +x east, +z south, as in sunDirection; the default camera looks north.
export const placePoint = (
  placement: Placement,
  x: number,
  y: number,
  z: number,
): readonly [number, number, number] => [
  placement.centreXZ + (x - placement.originX) * placement.unitsPerMetre,
  placement.groundY + z * placement.unitsPerMetre,
  placement.centreXZ - (y - placement.originY) * placement.unitsPerMetre,
];

const CENTIMETRES = 100;

const triangleKey = (triangle: SoupTriangle): string => {
  const k = triangle.corners;
  const corners = [0, 3, 6].map((i) =>
    [k[i], k[i + 1], k[i + 2]]
      .map((v) => String(Math.round((v ?? 0) * CENTIMETRES)))
      .join(","),
  );
  return corners.sort().join("|");
};

/** Drops each candidate that has the same three corners, to 1 cm, as a triangle in `kept`. */
export const withoutCoincidentTriangles = (
  candidates: readonly SoupTriangle[],
  kept: readonly SoupTriangle[],
): SoupTriangle[] => {
  const taken = new Set(kept.map(triangleKey));
  return candidates.filter((triangle) => !taken.has(triangleKey(triangle)));
};

/** `rect` carried into another projection that keeps east and north. */
export const mapRect = (
  { minX, minY, maxX, maxY }: Rect,
  to: (point: readonly [number, number]) => readonly [number, number],
): Rect => {
  const [west, south] = to([minX, minY]);
  const [east, north] = to([maxX, maxY]);
  return { minX: west, minY: south, maxX: east, maxY: north };
};
