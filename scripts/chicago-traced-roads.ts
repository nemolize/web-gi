// Stretches of road that the National Map centrelines stop short of, traced
// on the 2019 NAIP imagery (docs/adr/0013-chicago-roads.md).
import type { Road } from "./chicago-road-network";
import type { Projection } from "./nyc-geojson";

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
    return {
      ...joined.road,
      line: [
        joined.end,
        ...continuesThrough.map(([lon, lat]) => project(lon, lat)),
      ],
    };
  });
