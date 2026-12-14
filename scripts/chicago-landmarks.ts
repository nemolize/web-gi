// Millennium Park's landmarks, built by hand in the converter's local metres.
// Plans are traced on the 2019 NAIP imagery and heights read off the lidar.
import type { HeightGrid } from "./lidar-grid";
import { polygonHas } from "./lidar-outline";
import { extrudeFootprint } from "./nyc-extrusion";
import type { Point, Polygon } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import type { Position, Profile } from "./swept-mesh";
import { loft, post, roundProfile, sweep } from "./swept-mesh";

export type LandmarkMaterials = {
  readonly steel: number;
  readonly walkway: number;
  readonly glass: number;
};

const traced =
  (west: number, north: number, metresPerPixel: number) =>
  ([x, y]: Point): Point => [
    west + x * metresPerPixel,
    north - y * metresPerPixel,
  ];

const rectangle = ([x, y]: Point, width: number, depth: number): Polygon => [
  [
    [x - width / 2, y - depth / 2],
    [x + width / 2, y - depth / 2],
    [x + width / 2, y + depth / 2],
    [x - width / 2, y + depth / 2],
  ],
];

const onFountain = traced(-305, -350, 7 / 120);
const TOWERS = [onFountain([580, 265]), onFountain([590, 1142])];
const TOWER = { width: 7, depth: 4.9, height: 15.2 };
const POOL = rectangle([-271, -391], 14.6, 64);

const onTrellis = traced(-172, -150, 0.1);
const WEST_ENDS: readonly Point[] = [
  [80, 385],
  [80, 570],
  [90, 750],
  [85, 935],
  [135, 1125],
  [155, 1305],
  [140, 1475],
  [185, 1660],
  [290, 1835],
  [355, 1935],
];
const EAST_ENDS: readonly Point[] = [
  [1045, 385],
  [1030, 560],
  [1000, 735],
  [985, 920],
  [1000, 1105],
  [990, 1290],
  [990, 1470],
  [970, 1640],
  [900, 1800],
  [790, 1920],
];
const PIPE_PLACES_NORTHWARD = 3;
const PIPE_MIDDLE = 565;
const PIPE_SAG = 50;
const PIPE = { radius: 0.25, sides: 6, segments: 24 };
const POST_RADIUS = 0.4;
const FRAME_HEIGHT = 8;
const CENTRE_X = -115;
const HALF_WIDTH = 52;
const RIDGE_BY_NORTHING: readonly (readonly [number, number])[] = [
  [-345, 8],
  [-310, 13],
  [-280, 15],
  [-250, 17],
  [-220, 17],
  [-188, 20],
];

const ridgeHeight = (y: number): number => {
  const next = RIDGE_BY_NORTHING.findIndex(([at]) => at >= y);
  const [y1, z1] = RIDGE_BY_NORTHING[
    next < 0 ? RIDGE_BY_NORTHING.length - 1 : next
  ] ?? [0, 0];
  const [y0, z0] = RIDGE_BY_NORTHING[next - 1] ?? [y1, z1];
  return y1 === y0 ? z1 : z0 + ((z1 - z0) * (y - y0)) / (y1 - y0);
};

export const trellisHeight = (x: number, y: number): number => {
  const across = Math.min(1, Math.abs(x - CENTRE_X) / HALF_WIDTH);
  return FRAME_HEIGHT + (ridgeHeight(y) - FRAME_HEIGHT) * (1 - across ** 2);
};

const quadratic = (a: Point, b: Point, c: Point, t: number): Point => [
  (1 - t) ** 2 * a[0] + 2 * t * (1 - t) * b[0] + t ** 2 * c[0],
  (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * b[1] + t ** 2 * c[1],
];

const trellisPipes = (): [Point, Point, Point][] =>
  (
    [
      [WEST_ENDS, EAST_ENDS],
      [EAST_ENDS, WEST_ENDS],
    ] as const
  ).flatMap(([from, to]) =>
    from
      .slice(PIPE_PLACES_NORTHWARD)
      .map((start, i): [Point, Point, Point] => [
        start,
        [PIPE_MIDDLE, start[1] + PIPE_SAG],
        to[i] ?? start,
      ]),
  );

const trellis = ({ steel }: LandmarkMaterials): Layer[] => {
  const section = roundProfile(PIPE.radius, PIPE.sides);
  const pipes = trellisPipes().flatMap((curve) => {
    const path = Array.from({ length: PIPE.segments + 1 }, (_, i): Position => {
      const [x, y] = onTrellis(quadratic(...curve, i / PIPE.segments));
      return [x, y, trellisHeight(x, y)];
    });
    return sweep(path, section, () => steel);
  });
  const posts = [...WEST_ENDS, ...EAST_ENDS].flatMap((end) => {
    const [x, y] = onTrellis(end);
    return post(x, y, 0, trellisHeight(x, y), POST_RADIUS, PIPE.sides, steel);
  });
  return [...pipes, ...posts];
};

const PLATES = [
  { west: -163, east: -143, front: -181, foot: 9, top: 22, bow: 3, lean: 5 },
  { west: -147, east: -128, front: -188, foot: 13, top: 30, bow: 5, lean: 7 },
  { west: -131, east: -111, front: -193, foot: 17, top: 34, bow: 3, lean: 4 },
  { west: -115, east: -94, front: -189, foot: 14, top: 33, bow: 6, lean: 8 },
  { west: -97, east: -80, front: -184, foot: 11, top: 27, bow: 4, lean: 7 },
  { west: -86, east: -71, front: -176, foot: 8, top: 21, bow: 3, lean: 4 },
];
const PLATE_SEGMENTS = 12;
const PLATE_BANDS = 4;
// The stage house behind the plates comes from the lidar; its front does not.
const PLATE_GROUND = rectangle([-117, -189], 98, 30);

const bandshell = ({ steel }: LandmarkMaterials): Layer[] =>
  PLATES.flatMap(({ west, east, front, foot, top, bow, lean }) => {
    const curves = Array.from({ length: PLATE_BANDS + 1 }, (_, band) => {
      const up = band / PLATE_BANDS;
      return Array.from({ length: PLATE_SEGMENTS + 1 }, (_, i): Position => {
        const across = i / PLATE_SEGMENTS;
        const belly = Math.sin(Math.PI * across);
        return [
          west + (east - west) * across,
          front - bow * belly - lean * up ** 2,
          foot + (top - foot) * up * (0.75 + 0.25 * belly),
        ];
      });
    });
    return curves
      .slice(1)
      .flatMap((upper, i) => loft(curves[i] ?? upper, upper, steel));
  });

const onBridge = traced(-55, -215, 13 / 120);
// The deck's middle, west to east, with its height above street level.
const DECK: readonly (readonly [number, number, number])[] = [
  [75, 600, 0.3],
  [60, 500, 2.5],
  [65, 420, 4.7],
  [130, 320, 5.4],
  [200, 275, 5.7],
  [290, 240, 6],
  [380, 232, 6.1],
  [470, 245, 6],
  [560, 285, 5.8],
  [630, 340, 5.6],
  [690, 410, 5.1],
  [740, 465, 4.8],
  [800, 490, 4.5],
  [860, 470, 4.2],
  [885, 420, 3.8],
  [885, 330, 3.5],
  [895, 255, 3.1],
  [930, 215, 2.9],
  [975, 205, 2.7],
  [1020, 225, 2.5],
  [1055, 265, 2.3],
  [1050, 320, 2.1],
  [1015, 390, 1.7],
  [995, 450, 1.4],
  [1000, 500, 1.2],
  [1030, 540, 1],
  [1080, 550, 0.9],
  [1180, 540, 0.3],
];
const DECK_STEPS = 3;
const DECK_HALF_WIDTH = 3;
const SKIRT_HALF_WIDTH = 5;
const BRIDGE_BY_NORTHING_SECTION: Profile = [
  [-SKIRT_HALF_WIDTH, -0.2],
  [-2, -1.4],
  [2, -1.4],
  [SKIRT_HALF_WIDTH, -0.2],
  [DECK_HALF_WIDTH, 0],
  [-DECK_HALF_WIDTH, 0],
];
const WALKWAY_EDGE = 4;

export const deckPath = (): Position[] => {
  const knots = DECK.map(([px, py, z]): Position => {
    const [x, y] = onBridge([px, py]);
    return [x, y, z];
  });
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
        Array.from({ length: DECK_STEPS }, (_, k) =>
          between(i, k / DECK_STEPS),
        ),
      ),
    knot(knots.length - 1),
  ];
};

const bridge = ({ steel, walkway }: LandmarkMaterials): Layer[] =>
  sweep(deckPath(), BRIDGE_BY_NORTHING_SECTION, (edge) =>
    edge === WALKWAY_EDGE ? walkway : steel,
  );

export const bridgeFootprint = (): Polygon[] => {
  const path = deckPath();
  return path.slice(1).map(([bx, by], i): Polygon => {
    const [ax, ay] = path[i] ?? [bx, by];
    const span = Math.hypot(bx - ax, by - ay);
    const rx = ((by - ay) / span) * SKIRT_HALF_WIDTH;
    const ry = (-(bx - ax) / span) * SKIRT_HALF_WIDTH;
    return [
      [
        [ax + rx, ay + ry],
        [bx + rx, by + ry],
        [bx - rx, by - ry],
        [ax - rx, ay - ry],
      ],
    ];
  });
};

const fountain = ({ glass }: LandmarkMaterials): Layer[] =>
  TOWERS.flatMap((at) =>
    extrudeFootprint(
      rectangle(at, TOWER.width, TOWER.depth),
      0,
      TOWER.height,
      glass,
      glass,
    ),
  );

const REPLACED_PLANS: readonly Polygon[] = [
  ...TOWERS.map((at) => rectangle(at, TOWER.width + 5, TOWER.depth + 5)),
  PLATE_GROUND,
];

export const discardReplacedReturns = ({
  side,
  cell,
  min,
  roof,
  vegetation,
  canopy,
}: HeightGrid): void => {
  for (let at = 0; at < roof.length; at++) {
    const centre: Point = [
      min + ((at % side) + 0.5) * cell,
      min + (Math.floor(at / side) + 0.5) * cell,
    ];
    if (!REPLACED_PLANS.some((plan) => polygonHas(plan, centre))) continue;
    for (const layer of [roof, vegetation, canopy]) layer[at] = -Infinity;
  }
};

export const pools: readonly Polygon[] = [POOL];

export const landmarkLayers = (materials: LandmarkMaterials): Layer[] => [
  ...fountain(materials),
  ...bandshell(materials),
  ...trellis(materials),
  ...bridge(materials),
];
