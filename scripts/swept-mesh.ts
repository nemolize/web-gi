import type { Point, Polygon } from "./nyc-geojson";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

export type Position = readonly [number, number, number];

/** A closed outline as (right of the path, up), anticlockwise seen from behind. */
export type Profile = readonly (readonly [number, number])[];

const triangle = (
  a: Position,
  b: Position,
  c: Position,
  material: number,
): Layer => ({
  material,
  triangle: soupTriangle([...a, ...b, ...c], 0, 1, 2),
});

// Level across the path, so that a climbing deck does not bank.
const rightOf = (path: readonly Position[], i: number): [number, number] => {
  const [ax, ay] = path[Math.max(0, i - 1)] ?? [0, 0];
  const [bx, by] = path[Math.min(path.length - 1, i + 1)] ?? [0, 0];
  const span = Math.hypot(bx - ax, by - ay);
  if (span === 0) throw new Error("A swept path cannot run straight up");
  return [(by - ay) / span, -(bx - ax) / span];
};

export const sweep = (
  path: readonly Position[],
  profile: Profile,
  material: (edge: number) => number,
): Layer[] => {
  const rings = path.map(([x, y, z], i) => {
    const [rx, ry] = rightOf(path, i);
    return profile.map(([right, up]): Position => [
      x + rx * right,
      y + ry * right,
      z + up,
    ]);
  });
  const layers: Layer[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    const near = rings[i] ?? [];
    const far = rings[i + 1] ?? [];
    near.forEach((a, edge) => {
      const next = (edge + 1) % near.length;
      const b = near[next] ?? a;
      const c = far[next] ?? a;
      const d = far[edge] ?? a;
      layers.push(
        triangle(a, c, b, material(edge)),
        triangle(a, d, c, material(edge)),
      );
    });
  }
  return layers;
};

export const roundProfile = (radius: number, sides: number): Profile =>
  Array.from({ length: sides }, (_, i) => {
    const angle = (2 * Math.PI * i) / sides;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });

export const post = (
  x: number,
  y: number,
  bottom: number,
  top: number,
  radius: number,
  sides: number,
  material: number,
): Layer[] => {
  const ring = roundProfile(radius, sides);
  return ring.flatMap(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % sides] ?? [ax, ay];
    const a: Position = [x + ax, y + ay, bottom];
    const b: Position = [x + bx, y + by, bottom];
    const c: Position = [x + bx, y + by, top];
    const d: Position = [x + ax, y + ay, top];
    return [triangle(a, b, c, material), triangle(a, c, d, material)];
  });
};

export const loft = (
  lower: readonly Position[],
  upper: readonly Position[],
  material: number,
): Layer[] => {
  if (lower.length !== upper.length) {
    throw new Error("Lofted curves need the same number of points");
  }
  return lower.slice(1).flatMap((b, i) => {
    const a = lower[i] ?? b;
    const c = upper[i + 1] ?? b;
    const d = upper[i] ?? b;
    return [triangle(a, b, c, material), triangle(a, c, d, material)];
  });
};

export const quadratic = (a: Point, b: Point, c: Point, t: number): Point => [
  (1 - t) ** 2 * a[0] + 2 * t * (1 - t) * b[0] + t ** 2 * c[0],
  (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * b[1] + t ** 2 * c[1],
];

/** A spline through `knots`, with `steps` segments between each pair. */
export const catmullRom = (
  knots: readonly Position[],
  steps: number,
): Position[] => {
  const knot = (i: number) =>
    knots[Math.max(0, Math.min(knots.length - 1, i))] ?? [0, 0, 0];
  const between = (i: number, t: number): Position => {
    const [a, b, c, d] = [knot(i - 1), knot(i), knot(i + 1), knot(i + 2)];
    const at = (axis: 0 | 1 | 2) =>
      0.5 *
      (2 * b[axis] +
        (c[axis] - a[axis]) * t +
        (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t ** 2 +
        (3 * (b[axis] - c[axis]) + d[axis] - a[axis]) * t ** 3);
    return [at(0), at(1), at(2)];
  };
  return [
    ...knots
      .slice(1)
      .flatMap((_, i) =>
        Array.from({ length: steps }, (_, k) => between(i, k / steps)),
      ),
    knot(knots.length - 1),
  ];
};

/** The ground under a sweep reaching `halfWidth` to either side of `path`. */
export const sweptFootprint = (
  path: readonly Position[],
  halfWidth: number,
): Polygon[] => {
  const sides = path.map(([x, y], i): [Point, Point] => {
    const [rx, ry] = rightOf(path, i);
    return [
      [x + rx * halfWidth, y + ry * halfWidth],
      [x - rx * halfWidth, y - ry * halfWidth],
    ];
  });
  return sides.slice(1).map(([farRight, farLeft], i): Polygon => {
    const [right, left] = sides[i] ?? [farRight, farLeft];
    return [[right, farRight, farLeft, left]];
  });
};
