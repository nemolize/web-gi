// Stretches of road that the National Map centrelines stop short of, traced
// on the 2019 NAIP imagery (docs/adr/0014-chicago-roads.md).
import type { Road } from "./chicago-road-network";
import type { Point, Projection } from "./nyc-geojson";

type Extension = {
  readonly name: string;
  readonly endsAt: readonly [number, number];
  readonly continuesThrough: readonly (readonly [number, number])[];
};

export const EXTENSIONS: readonly Extension[] = [
  {
    name: "E Ohio St",
    endsAt: [-87.6043, 41.8933],
    continuesThrough: [
      [-87.6035, 41.89333],
      [-87.603, 41.89334],
      [-87.6025, 41.89334],
    ],
  },
  {
    name: "",
    endsAt: [-87.60464, 41.89223],
    continuesThrough: [
      [-87.603, 41.89225],
      [-87.602, 41.89227],
      [-87.601, 41.892285],
    ],
  },
];

const JOIN_METRES = 3;
const CLEAR_METRES = 8;

const distanceToSegment = (
  [px, py]: Point,
  [ax, ay]: Point,
  [bx, by]: Point,
): number => {
  const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t =
    length2 === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length2,
          ),
        );
  return Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay)));
};

const clearOf = (stretch: readonly Point[], other: Road): boolean =>
  stretch.slice(1).every((end, i) => {
    const start = stretch[i] ?? end;
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / 4),
    );
    return Array.from({ length: steps + 1 }, (_, n): Point => [
      start[0] + ((end[0] - start[0]) * n) / steps,
      start[1] + ((end[1] - start[1]) * n) / steps,
    ]).every((at) =>
      other.line
        .slice(1)
        .every(
          (to, k) =>
            distanceToSegment(at, other.line[k] ?? to, to) > CLEAR_METRES,
        ),
    );
  });

export const tracedRoads = (
  roads: readonly Road[],
  project: Projection,
): Road[] =>
  EXTENSIONS.map(({ name, endsAt, continuesThrough }) => {
    const [fx, fy] = project(...endsAt);
    const joined = roads
      .filter((road) => road.name === name)
      .flatMap((road) =>
        [road.line[0], road.line.at(-1)].flatMap((end) =>
          end ? [{ road, end, gap: Math.hypot(end[0] - fx, end[1] - fy) }] : [],
        ),
      )
      .filter(({ gap }) => gap <= JOIN_METRES)
      .sort((a, b) => a.gap - b.gap)[0];
    if (!joined) {
      throw new Error(`No end of "${name}" lies near ${endsAt.join(", ")}`);
    }
    const line = [
      joined.end,
      ...continuesThrough.map(([lon, lat]) => project(lon, lat)),
    ];
    const crowded = roads.find(
      (road) => road !== joined.road && !clearOf(line, road),
    );
    if (crowded) {
      throw new Error(
        `The data now has "${crowded.name}" within ${String(CLEAR_METRES)} m of the traced stretch of "${name}"`,
      );
    }
    return { ...joined.road, line };
  });
