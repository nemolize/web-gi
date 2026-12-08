import type { SoupTriangle } from "./plateau-city";
import { soupTriangle } from "./plateau-city";

export type GroundHeight = (x: number, y: number) => number | undefined;
export type OwnHeight = (x: number, y: number, z: number) => number;

const HEIGHT_CELL_METRES = 20;
const SAMPLE_FRACTIONS = [0.25, 0.5, 0.75] as const;
// Chosen empirically, no fixed source: 8 halvings take a 600 m edge under 3 m.
// Hair-thin source triangles never settle, so passes are capped, not awaited.
const MAX_PASSES = 8;

const cellOf = (metres: number): number =>
  Math.floor(metres / HEIGHT_CELL_METRES);

const cellKey = (i: number, j: number): string => `${String(i)},${String(j)}`;

export const groundHeightField = (
  triangles: readonly SoupTriangle[],
): GroundHeight => {
  const cells = new Map<string, SoupTriangle[]>();
  for (const triangle of triangles) {
    const k = triangle.corners;
    const xs = [k[0], k[3], k[6]];
    const ys = [k[1], k[4], k[7]];
    for (let i = cellOf(Math.min(...xs)); i <= cellOf(Math.max(...xs)); i++) {
      for (let j = cellOf(Math.min(...ys)); j <= cellOf(Math.max(...ys)); j++) {
        const list = cells.get(cellKey(i, j)) ?? [];
        list.push(triangle);
        cells.set(cellKey(i, j), list);
      }
    }
  }
  return (x, y) => {
    for (const { corners } of cells.get(cellKey(cellOf(x), cellOf(y))) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = corners;
      const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (denominator === 0) continue;
      const wa = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / denominator;
      const wb = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / denominator;
      const wc = 1 - wa - wb;
      if (Math.min(wa, wb, wc) >= -1e-9) return wa * az + wb * bz + wc * cz;
    }
    return undefined;
  };
};

type Vertex = { readonly x: number; readonly y: number; readonly z: number };
type Corners = readonly [number, number, number];

/**
 * Lifts road triangles `lift` metres over the ground (or their own height, if
 * higher), splitting edges whose chord strays from that surface, both sides alike.
 */
export const drapeTriangles = (
  triangles: readonly SoupTriangle[],
  groundHeight: GroundHeight,
  lift: number,
  minEdge: number,
  ownHeight: OwnHeight = (_x, _y, z) => z,
): SoupTriangle[] => {
  const tolerance = lift / 2;
  const vertices: Vertex[] = [];
  const idOf = new Map<string, number>();
  const addVertex = (x: number, y: number, z: number): number => {
    const key = `${String(x)},${String(y)},${String(z)}`;
    const known = idOf.get(key);
    if (known !== undefined) return known;
    vertices.push({ x, y, z });
    idOf.set(key, vertices.length - 1);
    return vertices.length - 1;
  };
  const at = (id: number): Vertex => vertices[id] ?? { x: 0, y: 0, z: 0 };
  const drapedZ = (x: number, y: number, z: number): number => {
    const own = ownHeight(x, y, z);
    return Math.max(own, groundHeight(x, y) ?? own) + lift;
  };
  const strays = (from: Vertex, to: Vertex, t: number): boolean => {
    const [x, y] = [from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t];
    const z = from.z + (to.z - from.z) * t;
    const chord =
      drapedZ(from.x, from.y, from.z) * (1 - t) + drapedZ(to.x, to.y, to.z) * t;
    return Math.abs(chord - drapedZ(x, y, z)) > tolerance;
  };
  const edgeKey = (a: number, b: number): string =>
    a < b ? `${String(a)}-${String(b)}` : `${String(b)}-${String(a)}`;
  const length = (a: number, b: number): number =>
    Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y);

  let faces: Corners[] = triangles.map(({ corners: k }) => [
    addVertex(k[0], k[1], k[2]),
    addVertex(k[3], k[4], k[5]),
    addVertex(k[6], k[7], k[8]),
  ]);
  const midpoints = new Map<string, number>();
  const midpoint = (a: number, b: number): number => {
    const known = midpoints.get(edgeKey(a, b));
    if (known !== undefined) return known;
    const [p, q] = a < b ? [at(a), at(b)] : [at(b), at(a)];
    const id = addVertex((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    midpoints.set(edgeKey(a, b), id);
    return id;
  };

  for (let pass = 0; ; pass++) {
    const marked = new Set<string>();
    const mark = (a: number, b: number): void => {
      if (length(a, b) > minEdge) marked.add(edgeKey(a, b));
    };
    const edgeStrays = (a: number, b: number): boolean => {
      const [p, q] = a < b ? [at(a), at(b)] : [at(b), at(a)];
      return SAMPLE_FRACTIONS.some((t) => strays(p, q, t));
    };
    for (const [a, b, c] of faces) {
      const edges = [
        [a, b],
        [b, c],
        [c, a],
      ] as const;
      for (const [u, v] of edges) if (edgeStrays(u, v)) mark(u, v);
      const [pa, pb, pc] = [at(a), at(b), at(c)];
      const [x, y, z] = [
        (pa.x + pb.x + pc.x) / 3,
        (pa.y + pb.y + pc.y) / 3,
        (pa.z + pb.z + pc.z) / 3,
      ];
      const flat =
        (drapedZ(pa.x, pa.y, pa.z) +
          drapedZ(pb.x, pb.y, pb.z) +
          drapedZ(pc.x, pc.y, pc.z)) /
        3;
      if (Math.abs(flat - drapedZ(x, y, z)) > tolerance) {
        const [longest] = [...edges].sort(
          ([a1, b1], [a2, b2]) => length(a2, b2) - length(a1, b1),
        );
        if (longest !== undefined) mark(...longest);
      }
    }
    if (marked.size === 0 || pass >= MAX_PASSES) break;
    const next: Corners[] = [];
    for (const [a, b, c] of faces) {
      const corners = [a, b, c] as const;
      const split = [0, 1, 2].filter((i) =>
        marked.has(edgeKey(corners[i] ?? 0, corners[(i + 1) % 3] ?? 0)),
      );
      if (split.length === 0) {
        next.push([a, b, c]);
        continue;
      }
      const first =
        split.length === 2 && !split.includes(0)
          ? 1
          : split.length === 2 && !split.includes(1)
            ? 2
            : (split[0] ?? 0);
      const v0 = corners[first] ?? 0;
      const v1 = corners[(first + 1) % 3] ?? 0;
      const v2 = corners[(first + 2) % 3] ?? 0;
      const m0 = midpoint(v0, v1);
      if (split.length === 1) {
        next.push([v0, m0, v2], [m0, v1, v2]);
      } else if (split.length === 2) {
        const m1 = midpoint(v1, v2);
        next.push([m0, v1, m1]);
        if (length(v0, m1) <= length(m0, v2)) {
          next.push([v0, m0, m1], [v0, m1, v2]);
        } else {
          next.push([v0, m0, v2], [m0, m1, v2]);
        }
      } else {
        const m1 = midpoint(v1, v2);
        const m2 = midpoint(v2, v0);
        next.push([v0, m0, m2], [m0, v1, m1], [m2, m1, v2], [m0, m1, m2]);
      }
    }
    faces = next;
  }

  return faces.map(([a, b, c]) => {
    const flat = [a, b, c].flatMap((id) => {
      const { x, y, z } = at(id);
      return [x, y, drapedZ(x, y, z)];
    });
    return soupTriangle(flat, 0, 1, 2);
  });
};
