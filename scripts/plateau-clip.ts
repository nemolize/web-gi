import type { Rect, SoupTriangle } from "./plateau-city";

type Point3 = readonly [number, number, number];

const clipEdge = (
  polygon: readonly Point3[],
  inside: (point: Point3) => boolean,
  cross: (a: Point3, b: Point3) => Point3,
): Point3[] => {
  const out: Point3[] = [];
  polygon.forEach((current, i) => {
    const previous = polygon[(i + polygon.length - 1) % polygon.length];
    if (previous === undefined) return;
    if (inside(current)) {
      if (!inside(previous)) out.push(cross(previous, current));
      out.push(current);
    } else if (inside(previous)) {
      out.push(cross(previous, current));
    }
  });
  return out;
};

const trianglePolygon = ({ corners: k }: SoupTriangle): Point3[] => [
  [k[0], k[1], k[2]],
  [k[3], k[4], k[5]],
  [k[6], k[7], k[8]],
];

const triangleFan = (
  polygon: readonly Point3[],
  up: number,
): SoupTriangle[] => {
  const [first, ...rest] = polygon;
  if (first === undefined) return [];
  const out: SoupTriangle[] = [];
  for (let i = 0; i + 1 < rest.length; i++) {
    const a = rest[i];
    const b = rest[i + 1];
    if (a === undefined || b === undefined) continue;
    out.push({ corners: [...first, ...a, ...b], up });
  }
  return out;
};

const lerpAt = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  axis: 0 | 1,
  value: number,
): readonly [number, number, number] => {
  const t = (value - a[axis]) / (b[axis] - a[axis]);
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
};

export const clipTriangle = (
  triangle: SoupTriangle,
  extent: Rect,
): SoupTriangle[] => {
  let polygon = trianglePolygon(triangle);
  const sides = [
    { axis: 0, bound: extent.minX, keep: (v: number) => v >= extent.minX },
    { axis: 0, bound: extent.maxX, keep: (v: number) => v <= extent.maxX },
    { axis: 1, bound: extent.minY, keep: (v: number) => v >= extent.minY },
    { axis: 1, bound: extent.maxY, keep: (v: number) => v <= extent.maxY },
  ] as const;
  for (const { axis, bound, keep } of sides) {
    polygon = clipEdge(
      polygon,
      (point) => keep(point[axis]),
      (a, b) => lerpAt(a, b, axis, bound),
    );
    if (polygon.length < 3) return [];
  }
  return triangleFan(polygon, triangle.up);
};

type Point2 = readonly [number, number];
/** Convex counterclockwise outline in EPSG:6677 horizontal metres. */
export type ConvexOpening = readonly [Point2, Point2, Point2, ...Point2[]];

const hasArea = ({ corners: k }: SoupTriangle): boolean => {
  const [ux, uy, uz] = [k[3] - k[0], k[4] - k[1], k[5] - k[2]];
  const [vx, vy, vz] = [k[6] - k[0], k[7] - k[1], k[8] - k[2]];
  return ux * vy !== uy * vx || ux * vz !== uz * vx || uy * vz !== uz * vy;
};

/** Removes a convex, counterclockwise opening in horizontal source coordinates. */
export const cutConvexOpening = (
  triangle: SoupTriangle,
  opening: ConvexOpening,
): SoupTriangle[] => {
  let inside = trianglePolygon(triangle);
  const outside: SoupTriangle[] = [];
  for (const [i, [x, y]] of opening.entries()) {
    const [nextX, nextY] = opening[i + 1] ?? opening[0];
    const side = (point: Point3): number =>
      (nextX - x) * (point[1] - y) - (nextY - y) * (point[0] - x);
    if (inside.every((point) => side(point) <= 0)) return [triangle];
    if (inside.every((point) => side(point) >= 0)) continue;
    const cross = (a: Point3, b: Point3): Point3 => {
      const from = side(a);
      const t = from / (from - side(b));
      return [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ];
    };
    outside.push(
      ...triangleFan(
        clipEdge(inside, (point) => side(point) <= 0, cross),
        triangle.up,
      ),
    );
    inside = clipEdge(inside, (point) => side(point) >= 0, cross);
  }
  return outside.filter(hasArea);
};
