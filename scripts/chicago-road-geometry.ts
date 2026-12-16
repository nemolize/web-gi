// Flat shapes along road centrelines, and the clipping they need.
import type { MultiPolygon, Pair, Polygon as Shape } from "polygon-clipping";
import polygonClipping from "polygon-clipping";

import type { Road } from "./chicago-road-network";
import { roadWidth } from "./chicago-road-network";
import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";
import type { Rect } from "./plateau-city";

// Clipping leaves needles thinner than this, which cannot be triangulated.
const MIN_THICKNESS = 0.05;

export type Segment = {
  readonly road: Road;
  readonly a: Point;
  readonly unit: Point;
  readonly length: number;
  readonly start: number;
  readonly width: number;
};

export const segmentsOf = (road: Road): Segment[] => {
  let start = 0;
  return road.line.slice(1).flatMap((b, i) => {
    const a = road.line[i] ?? b;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.01) return [];
    const unit: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const segment = {
      road,
      a,
      unit,
      length,
      start,
      width: roadWidth(road),
    };
    start += length;
    return [segment];
  });
};

// About a millimetre, so that paving still meets the unsnapped lawn and water.
const SNAP_PER_METRE = 1024;

// Snapped: the clipper throws on nearly coincident edges.
export const snapped = (x: number, y: number): Pair => [
  Math.round(x * SNAP_PER_METRE) / SNAP_PER_METRE,
  Math.round(y * SNAP_PER_METRE) / SNAP_PER_METRE,
];

export const strip = (
  { a: [x, y], unit: [ux, uy] }: Segment,
  from: number,
  to: number,
  width: number,
): Shape => {
  const at = (along: number, across: number) =>
    snapped(x + ux * along - uy * across, y + uy * along + ux * across);
  const half = width / 2;
  return [[at(from, -half), at(to, -half), at(to, half), at(from, half)]];
};

export const disc = ([x, y]: Point, radius: number): Shape => [
  Array.from({ length: 8 }, (_, i) =>
    snapped(
      x + radius * Math.cos((i * Math.PI) / 4),
      y + radius * Math.sin((i * Math.PI) / 4),
    ),
  ),
];

export const boundsOf = (shape: Shape): Rect => {
  const xs = shape.flatMap((ring) => ring.map(([x]) => x));
  const ys = shape.flatMap((ring) => ring.map(([, y]) => y));
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
};

const overlaps = (a: Rect, b: Rect) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

export type Boxed<T> = { readonly value: T; readonly bounds: Rect };

export const boxed = <T>(value: T, shape: Shape): Boxed<T> => ({
  value,
  bounds: boundsOf(shape),
});

export const near = <T>(items: readonly Boxed<T>[], bounds: Rect): T[] =>
  items
    .filter((item) => overlaps(item.bounds, bounds))
    .map(({ value }) => value);

export const shapeArea = (shapes: MultiPolygon) =>
  shapes.reduce(
    (total, rings) =>
      total +
      rings.reduce(
        (sum, ring, i) =>
          sum + (i === 0 ? 1 : -1) * Math.abs(signedArea(ring.slice(0, -1))),
        0,
      ),
    0,
  );

const perimeter = (ring: readonly Pair[]) =>
  ring.reduce((total, [x, y], i) => {
    const [px, py] = ring.at(i - 1) ?? [x, y];
    return total + Math.hypot(x - px, y - py);
  }, 0);

export const despiked = (ring: readonly Point[]): Point[] => {
  const tip = ring.findIndex(([x, y], i) => {
    const [px, py] = ring.at(i - 1) ?? [x, y];
    const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
    const turn = (px - x) * (ny - y) - (py - y) * (nx - x);
    const forth = (px - x) * (nx - x) + (py - y) * (ny - y);
    const reach = Math.hypot(nx - x, ny - y) || 1;
    // Within two snapping steps of folding straight back.
    return forth > 0 && Math.abs(turn) / reach < 2 / SNAP_PER_METRE;
  });
  return tip < 0 || ring.length <= 3
    ? [...ring]
    : despiked(ring.filter((_, i) => i !== tip));
};

export const openRings = (shapes: MultiPolygon): Polygon[] =>
  shapes
    .filter(
      (rings) =>
        2 * shapeArea([rings]) > MIN_THICKNESS * perimeter(rings[0] ?? []),
    )
    .map((rings) => rings.map((ring) => ring.slice(0, -1)));

const resnapped = (shapes: MultiPolygon): MultiPolygon =>
  shapes.map((rings) =>
    rings.map((ring) => ring.map(([x, y]) => snapped(x, y))),
  );

// One cut at a time, each snapped: cut all at once, the clipper throws.
export const difference = (
  from: MultiPolygon | Shape,
  cuts: readonly (Shape | MultiPolygon)[],
): MultiPolygon =>
  cuts.reduce<MultiPolygon>(
    (left, cut) =>
      left.length ? resnapped(polygonClipping.difference(left, cut)) : left,
    polygonClipping.union(from),
  );

export const toShape = (polygon: Polygon): Shape =>
  polygon.map((ring) => ring.map(([x, y]) => snapped(x, y)));
