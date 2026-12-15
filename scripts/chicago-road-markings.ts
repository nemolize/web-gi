// Lane lines and crosswalks, placed by rule along the centrelines.
import type { Polygon as Shape } from "polygon-clipping";

import { TOLERANCE_METRES } from "./chicago-road-chains";
import type { Boxed, Segment } from "./chicago-road-geometry";
import {
  boundsOf,
  boxed,
  difference,
  near,
  openRings,
  segmentsOf,
  shapeArea,
  strip,
  toShape,
} from "./chicago-road-geometry";
import type { Road } from "./chicago-road-network";
import { ROAD_CLASS, roadWidth } from "./chicago-road-network";
import {
  BAR_PERIOD_METRES,
  CROSSWALK_DEPTH_METRES,
  DASH_PERIOD_METRES,
} from "./chicago-road-paint";
import type { Point, Polygon } from "./nyc-geojson";

const LANE_METRES = 3.5;
const CROSSWALK_GAP = 0.5;
const END_SLACK_METRES = 0.5;
// How much of a crosswalk another street may cover before it is left out.
const MAX_COVERED_SQUARE_METRES = 1;
export const CROSSWALK = 0;

const laneCount = (road: Road): number =>
  Math.max(1, Math.floor(roadWidth(road) / LANE_METRES));

export type Marking = {
  readonly polygon: Polygon;
  readonly lanes: number;
  readonly uvAt: (point: Point) => Point;
};

const crosses = ({ road }: Segment) =>
  road.street !== "" &&
  road.roadClass !== ROAD_CLASS.controlledAccess &&
  road.roadClass !== ROAD_CLASS.ramp;

const meeting = (first: Segment, second: Segment): Point | undefined => {
  const [px, py] = first.unit;
  const [qx, qy] = second.unit;
  const turn = px * qy - py * qx;
  // Under about 17° the two run alongside rather than cross.
  if (Math.abs(turn) < 0.3) return undefined;
  const dx = second.a[0] - first.a[0];
  const dy = second.a[1] - first.a[1];
  const t = (dx * qy - dy * qx) / turn;
  const s = (dx * py - dy * px) / turn;
  const within = (at: number, length: number) =>
    at > -END_SLACK_METRES && at < length + END_SLACK_METRES;
  return within(t, first.length) && within(s, second.length)
    ? [first.a[0] + px * t, first.a[1] + py * t]
    : undefined;
};

const carriesOn = (street: readonly Segment[], [x, y]: Point): boolean =>
  street.some(({ a, unit: [ux, uy], length }) => {
    const along = (x - a[0]) * ux + (y - a[1]) * uy;
    const across = (y - a[1]) * ux - (x - a[0]) * uy;
    return (
      along > -END_SLACK_METRES &&
      along < length + END_SLACK_METRES &&
      Math.abs(across) < TOLERANCE_METRES
    );
  });

const crosswalks = (
  segments: readonly Segment[],
  others: (segment: Segment, shape: Shape) => Shape[],
): { marking: Marking; shape: Shape }[] => {
  const streets = new Map<string, Segment[]>();
  const eligible = segments.filter(crosses);
  for (const segment of eligible) {
    const found = streets.get(segment.road.street);
    if (found) found.push(segment);
    else streets.set(segment.road.street, [segment]);
  }
  const bounded = eligible.map((segment) =>
    boxed(segment, strip(segment, 0, segment.length, segment.width)),
  );
  const placed: Boxed<Shape>[] = [];
  const found: { marking: Marking; shape: Shape }[] = [];
  for (const { value: segment, bounds } of bounded) {
    for (const other of near(bounded, bounds)) {
      if (other.road.street === segment.road.street) continue;
      const at = meeting(segment, other);
      if (!at) continue;
      for (const sign of [-1, 1]) {
        const arm: Segment = {
          ...segment,
          a: at,
          unit: [segment.unit[0] * sign, segment.unit[1] * sign],
        };
        const [px, py] = segment.unit;
        const [qx, qy] = other.unit;
        // Where the whole width of the arm has left the other street's strip.
        const from =
          (other.width / 2 + (arm.width / 2) * Math.abs(px * qx + py * qy)) /
            Math.abs(px * qy - py * qx) +
          CROSSWALK_GAP;
        const to = from + CROSSWALK_DEPTH_METRES;
        const far: Point = [at[0] + arm.unit[0] * to, at[1] + arm.unit[1] * to];
        if (!carriesOn(streets.get(segment.road.street) ?? [], far)) continue;
        const shape = strip(arm, from, to, arm.width);
        const clear = shapeArea(difference(shape, others(segment, shape)));
        const area = arm.width * CROSSWALK_DEPTH_METRES;
        if (clear < area - MAX_COVERED_SQUARE_METRES) continue;
        // Two crosswalks would share a surface, so any overlap drops the later.
        const free = difference(shape, near(placed, boundsOf(shape)));
        if (shapeArea(free) < shapeArea(difference(shape, [])) - 0.01) continue;
        const [ux, uy] = arm.unit;
        const [x, y] = arm.a;
        const half = arm.width / 2;
        placed.push(boxed(shape, shape));
        found.push({
          shape,
          marking: {
            polygon: shape,
            lanes: CROSSWALK,
            uvAt: ([px, py]) => [
              ((py - y) * ux - (px - x) * uy + half) / BAR_PERIOD_METRES,
              ((px - x) * ux + (py - y) * uy - from) / CROSSWALK_DEPTH_METRES,
            ],
          },
        });
      }
    }
  }
  return found;
};

const laneUv =
  ({ a: [x, y], unit: [ux, uy], width, start }: Segment) =>
  ([px, py]: Point): Point => [
    ((py - y) * ux - (px - x) * uy + width / 2) / width,
    ((px - x) * ux + (py - y) * uy + start) / DASH_PERIOD_METRES,
  ];

/** Markings over the whole network, not yet clipped to the paving. */
export const roadMarkings = (roads: readonly Road[]): Marking[] => {
  const segments = roads.flatMap(segmentsOf);
  const buffers = segments.map((segment) => {
    const shape = strip(segment, 0, segment.length, segment.width);
    return boxed({ street: segment.road.street, shape }, shape);
  });
  const others = ({ road }: Segment, shape: Shape) =>
    near(buffers, boundsOf(shape))
      .filter(({ street }) => street !== road.street)
      .map((found) => found.shape);

  const walks = crosswalks(segments, others);
  const placed = walks.map(({ shape }) => boxed(shape, shape));
  const lanes = segments
    .filter(
      (segment) =>
        segment.road.roadClass !== ROAD_CLASS.ramp &&
        laneCount(segment.road) > 1,
    )
    // Where two strips of a street overlap, the wider one keeps its lines.
    .sort((a, b) => b.width - a.width)
    .flatMap((segment) => {
      const shape = strip(segment, 0, segment.length, segment.width);
      const left = difference(shape, [
        ...others(segment, shape),
        ...near(placed, boundsOf(shape)),
      ]);
      const uvAt = laneUv(segment);
      return openRings(left).map((polygon) => {
        const piece = toShape(polygon);
        placed.push(boxed(piece, piece));
        return { polygon, lanes: laneCount(segment.road), uvAt };
      });
    });
  return [...walks.map(({ marking }) => marking), ...lanes];
};
