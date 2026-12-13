import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";

/**
 * Boundary rings of a set of grid cells, in cell-corner coordinates with y
 * north: outer rings counter-clockwise, holes clockwise.
 */
export const traceRings = (
  cells: readonly number[],
  side: number,
): Point[][] => {
  const inside = new Set(cells);
  const stride = side + 1;
  const corner = (i: number, j: number) => j * stride + i;
  const edges = new Map<number, number[]>();
  const addEdge = (from: number, to: number) => {
    const list = edges.get(from);
    if (list === undefined) edges.set(from, [to]);
    else list.push(to);
  };
  for (const at of cells) {
    const i = at % side;
    const j = Math.floor(at / side);
    if (j === 0 || !inside.has(at - side)) {
      addEdge(corner(i, j), corner(i + 1, j));
    }
    if (i === side - 1 || !inside.has(at + 1)) {
      addEdge(corner(i + 1, j), corner(i + 1, j + 1));
    }
    if (j === side - 1 || !inside.has(at + side)) {
      addEdge(corner(i + 1, j + 1), corner(i, j + 1));
    }
    if (i === 0 || !inside.has(at - 1)) {
      addEdge(corner(i, j + 1), corner(i, j));
    }
  }

  const point = (id: number): Point => [id % stride, Math.floor(id / stride)];
  const rings: Point[][] = [];
  for (const [start, outgoing] of edges) {
    while (outgoing.length > 0) {
      const ring: number[] = [start];
      let previous = start;
      let current = outgoing.pop() ?? start;
      while (current !== start) {
        ring.push(current);
        const choices = edges.get(current) ?? [];
        // Where two cells meet only at a corner, turn left to keep rings simple.
        const [px, py] = point(previous);
        const [x, y] = point(current);
        const left = corner(x - (y - py), y + (x - px));
        const turn = choices.indexOf(left);
        const [next] = choices.splice(turn === -1 ? 0 : turn, 1);
        if (next === undefined) throw new Error("Open region boundary");
        previous = current;
        current = next;
      }
      rings.push(ring.map(point));
    }
  }
  return rings;
};

const distanceToChord = ([x, y]: Point, a: Point, b: Point): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const span = dx * dx + dy * dy;
  const t =
    span === 0
      ? 0
      : Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / span));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
};

const simplifyPath = (points: readonly Point[], tolerance: number): Point[] => {
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span !== undefined; span = spans.pop()) {
    const [from, to] = span;
    let worst = 0;
    let index = -1;
    for (let i = from + 1; i < to; i++) {
      const d = distanceToChord(
        points[i] ?? [0, 0],
        points[from] ?? [0, 0],
        points[to] ?? [0, 0],
      );
      if (d > worst) [worst, index] = [d, i];
    }
    if (index !== -1 && worst > tolerance) {
      keep[index] = true;
      spans.push([from, index], [index, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
};

const farthestFrom = (ring: readonly Point[], [x, y]: Point): number => {
  let far = 0;
  let farthest = -1;
  ring.forEach(([px, py], i) => {
    const d = Math.hypot(px - x, py - y);
    if (d > farthest) [far, farthest] = [i, d];
  });
  return far;
};

export const simplifyRing = (
  ring: readonly Point[],
  tolerance: number,
): Point[] => {
  if (ring.length === 0) return [];
  const centroid: Point = [
    ring.reduce((sum, [x]) => sum + x, 0) / ring.length,
    ring.reduce((sum, [, y]) => sum + y, 0) / ring.length,
  ];
  // A start in the middle of an edge would let the corner beside it be dropped.
  const start = farthestFrom(ring, centroid);
  const turned = [...ring.slice(start), ...ring.slice(0, start)];
  const [first = [0, 0]] = turned;
  const far = farthestFrom(turned, first);
  const out = simplifyPath(turned.slice(0, far + 1), tolerance);
  const back = simplifyPath([...turned.slice(far), first], tolerance);
  return [...out.slice(0, -1), ...back.slice(0, -1)];
};

const side = (a: Point, b: Point, c: Point): number =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

export const isSimple = (rings: Polygon): boolean => {
  const edges = rings.flatMap((ring) =>
    ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] ?? a })),
  );
  const onSegment = (a: Point, b: Point, p: Point) =>
    side(a, b, p) === 0 &&
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1]);
  const same = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1];
  return edges.every((first, i) =>
    edges.slice(i + 1).every(({ a, b }) => {
      const { a: c, b: d } = first;
      const adjacent = same(a, d) || same(b, c);
      if (adjacent) return !(onSegment(c, d, a) && onSegment(c, d, b));
      const crosses =
        side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
      return !(
        crosses ||
        onSegment(c, d, a) ||
        onSegment(c, d, b) ||
        onSegment(a, b, c) ||
        onSegment(a, b, d)
      );
    }),
  );
};

export type OutlineOptions = {
  /** Outline error allowed when simplifying, in cells. */
  readonly tolerance: number;
  readonly minHoleCells: number;
};

export const polygonHas = (polygon: Polygon, [x, y]: Point): boolean => {
  let within = false;
  for (const ring of polygon) {
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) {
        within = !within;
      }
    });
  }
  return within;
};

/**
 * The polygons covering a region. `occupied` marks cells under any building:
 * a hole over a taller tier is filled, since that tier hides what is inside it.
 */
export const regionPolygons = (
  cells: readonly number[],
  width: number,
  occupied: (cell: number) => boolean,
  { tolerance, minHoleCells }: OutlineOptions,
): Polygon[] => {
  const rings = traceRings(cells, width);
  const shells = rings.filter((ring) => signedArea(ring) > 0);
  const holeCell = ([a, b]: readonly Point[]): number => {
    const [ax, ay] = a ?? [0, 0];
    const [bx, by] = b ?? [0, 0];
    const x = Math.floor((ax + bx) / 2 + (by - ay) / 2);
    const y = Math.floor((ay + by) / 2 - (bx - ax) / 2);
    return y * width + x;
  };
  const holes = rings.filter(
    (ring) => -signedArea(ring) >= minHoleCells && !occupied(holeCell(ring)),
  );

  return shells.flatMap((shell) => {
    const own = holes.filter((hole) => {
      const at = holeCell(hole);
      return polygonHas(
        [shell],
        [(at % width) + 0.5, Math.floor(at / width) + 0.5],
      );
    });
    for (const limit of [tolerance, tolerance / 2, tolerance / 4, 0]) {
      const polygon = [shell, ...own].map((ring) => simplifyRing(ring, limit));
      if (polygon.every((ring) => ring.length >= 3) && isSimple(polygon)) {
        return [polygon];
      }
    }
    return [[shell]];
  });
};
