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

export const simplifyPath = (
  points: readonly Point[],
  tolerance: number,
): Point[] => {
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

const orientation = (a: Point, b: Point, c: Point): number =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

export const isSimple = (rings: Polygon): boolean => {
  const edges = rings.flatMap((ring) =>
    ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] ?? a })),
  );
  const onSegment = (a: Point, b: Point, p: Point) =>
    orientation(a, b, p) === 0 &&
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
        orientation(a, b, c) * orientation(a, b, d) < 0 &&
        orientation(c, d, a) * orientation(c, d, b) < 0;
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

const DISC_SIDES = 24;

export const discRing = (ring: readonly Point[]): Point[] => {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y++) {
    for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x++) {
      if (!polygonHas([ring], [x, y])) continue;
      count++;
      sumX += x;
      sumY += y;
    }
  }
  const step = (2 * Math.PI) / DISC_SIDES;
  const radius = Math.sqrt((2 * count) / (DISC_SIDES * Math.sin(step)));
  return Array.from({ length: DISC_SIDES }, (_, i) => [
    sumX / count + radius * Math.cos(i * step),
    sumY / count + radius * Math.sin(i * step),
  ]);
};

// Edges at least this long are straight facades, whose corners stay.
const FACADE_CELLS = 9;
const CURVE_TOLERANCE_CELLS = 0.8;

const averaged = (ring: readonly Point[]): Point[] =>
  ring.map(([x, y], i) => {
    const [px, py] = ring[(i + ring.length - 1) % ring.length] ?? [x, y];
    const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
    return [(px + 2 * x + nx) / 4, (py + 2 * y + ny) / 4];
  });

/** Chaikin's corner cutting, except where two facades meet. */
const cutCorners = (ring: readonly Point[], kept: Set<Point>): Point[] =>
  ring.flatMap((point, i) => {
    const [x, y] = point;
    const beside = [ring.length - 1, 1].map(
      (step) => ring[(i + step) % ring.length] ?? point,
    );
    // Remembered, because cutting a neighbour shortens a facade.
    if (
      kept.has(point) ||
      beside.every(([u, v]) => Math.hypot(u - x, v - y) >= FACADE_CELLS)
    ) {
      kept.add(point);
      return [point];
    }
    return beside.map(([u, v]): Point => [(3 * x + u) / 4, (3 * y + v) / 4]);
  });

/** The outline of a plan known to be curved, without the traced steps. */
export const curvedRing = (ring: readonly Point[]): Point[] => {
  // Steps of one cell, so that averaging acts evenly along the outline.
  const steps = ring.flatMap(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
    const count = Math.max(1, Math.round(Math.hypot(nx - x, ny - y)));
    return Array.from({ length: count }, (_, k): Point => [
      x + ((nx - x) * k) / count,
      y + ((ny - y) * k) / count,
    ]);
  });
  const smooth = averaged(averaged(averaged(steps)));
  const corners = new Set<Point>();
  const simple = simplifyRing(smooth, CURVE_TOLERANCE_CELLS);
  return cutCorners(cutCorners(simple, corners), corners);
};

export type OutlineOptions = {
  /** Outline error allowed when simplifying, in cells. */
  readonly tolerance: number;
  readonly minHoleCells: number;
  /** The plan is known to be circular or curved: the traced steps cannot tell. */
  readonly shape?: "round" | "curved" | undefined;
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
 * The polygons covering a region. `occupied` marks cells under a taller tier:
 * such a hole is filled, since the tier hides what is inside it.
 */
export const regionPolygons = (
  cells: readonly number[],
  side: number,
  occupied: (cell: number) => boolean,
  { tolerance, minHoleCells, shape }: OutlineOptions,
): Polygon[] => {
  const rings = traceRings(cells, side);
  const shells = rings.filter((ring) => signedArea(ring) > 0);
  const holeCell = ([a, b]: readonly Point[]): number => {
    const [ax, ay] = a ?? [0, 0];
    const [bx, by] = b ?? [0, 0];
    const x = Math.floor((ax + bx) / 2 + (by - ay) / 2);
    const y = Math.floor((ay + by) / 2 - (bx - ax) / 2);
    return y * side + x;
  };
  const holes = rings.filter(
    (ring) => -signedArea(ring) >= minHoleCells && !occupied(holeCell(ring)),
  );

  return shells.flatMap((shell) => {
    const own = holes.filter((hole) => {
      const at = holeCell(hole);
      return polygonHas(
        [shell],
        [(at % side) + 0.5, Math.floor(at / side) + 0.5],
      );
    });
    if (shape) {
      const outer = shape === "round" ? discRing(shell) : curvedRing(shell);
      const curved = [outer, ...own.map((r) => simplifyRing(r, 0))];
      if (isSimple(curved)) return [curved];
    }
    for (const limit of [tolerance, tolerance / 2, tolerance / 4, 0]) {
      const polygon = [shell, ...own].map((ring) => simplifyRing(ring, limit));
      if (polygon.every((ring) => ring.length >= 3) && isSimple(polygon)) {
        return [polygon];
      }
    }
    return [[shell]];
  });
};
