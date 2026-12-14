import type { Point } from "./nyc-geojson";
import { alongPath, pathLength } from "./sf-roads";
import type { Terrain } from "./sf-terrain";
import { heightAt } from "./sf-terrain";

// Metres from the scene centre, x east, y north. Drawn for the picture.
const CITY_COAST: Point[] = [
  [-750, -720],
  [-300, -790],
  [260, -750],
  [650, -590],
  [790, -260],
  [800, 120],
  [740, 300],
  [540, 390],
  [380, 560],
  [120, 650],
  [-80, 580],
  [-180, 470],
  [-250, 520],
  [-300, 610],
  [-440, 590],
  [-520, 440],
  [-690, 340],
  [-810, 40],
  [-800, -420],
];
const FAR_COAST: Point[] = [
  [-560, 1400],
  [-200, 1340],
  [60, 1360],
  [220, 1500],
  [520, 1580],
  [640, 1780],
  [420, 1980],
  [-200, 2040],
  [-720, 1900],
  [-800, 1620],
];
export const QUAY: {
  readonly coitTower: Point;
  readonly ferryBuilding: readonly [number, number];
  readonly alcatraz: readonly [number, number];
  readonly palms: readonly Point[];
} = {
  coitTower: [80, 500],
  ferryBuilding: [800, 225],
  alcatraz: [470, 960],
  palms: [
    [705, 130],
    [715, 175],
    [710, 290],
    [690, 330],
    [690, 80],
    [720, 20],
    [725, -40],
    [722, -100],
    [718, -170],
  ],
};
export const SIGHTS = {
  lawn: [610, 25],
  lombard: [250, -120],
  palace: [-190, 415],
} as const satisfies Record<string, Point>;
type Sight = keyof typeof SIGHTS;
const SIGHT_NAMES: readonly Sight[] = ["lawn", "lombard", "palace"];
// Each sight's footprint as [west, south, east, north] from its position.
const SIGHT_ZONES: Record<
  Sight,
  readonly (readonly [number, number, number, number])[]
> = {
  lawn: [[-32, -106, 90, 106]],
  lombard: [[-126, -60, 131, 60]],
  palace: [
    [-100, -100, 100, 100],
    [-132, 4, -44, 38],
    [4, -132, 40, -44],
  ],
};
export const inSightZone = ([x, y]: Point, sight: Sight): boolean => {
  const [sx, sy] = SIGHTS[sight];
  return SIGHT_ZONES[sight].some(
    ([west, south, east, north]) =>
      x - sx >= west && x - sx <= east && y - sy >= south && y - sy <= north,
  );
};
export const BRIDGE_ENDS: [Point, Point] = [
  [-365, 500],
  [-85, 1430],
];
const STREET_BENDS: Point[] = [
  [-520, -50],
  [-330, 25],
  [-130, -5],
  [60, 60],
  [250, 170],
  [480, 150],
  [640, 170],
  [780, 250],
];
export const HILL_STREET: Point[] = STREET_BENDS.slice(1).flatMap((c, i) => {
  const b = STREET_BENDS[i] ?? c;
  const a = STREET_BENDS[i - 1] ?? b;
  const d = STREET_BENDS[i + 2] ?? c;
  const spline = (t: number, k: 0 | 1): number =>
    0.5 *
    (2 * b[k] +
      (c[k] - a[k]) * t +
      (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
      (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
  const count = i === STREET_BENDS.length - 2 ? 7 : 6;
  return Array.from({ length: count }, (_, n): Point => [
    spline(n / 6, 0),
    spline(n / 6, 1),
  ]);
});
export const STREET_METRES = pathLength(HILL_STREET);
export const alongStreet = (metres: number) => alongPath(HILL_STREET, metres);
export const CROSS_STREET_SHARES = [0.36, 0.69];
export const crossStreets: readonly Point[][] = CROSS_STREET_SHARES.map(
  (share) => {
    const { at, heading } = alongStreet(share * STREET_METRES);
    return [-150, -50, 50, 150].map((reach): Point => [
      at[0] - heading[1] * reach,
      at[1] + heading[0] * reach,
    ]);
  },
);
export const BRIDGE_ROADS: Point[][] = [
  [BRIDGE_ENDS[0], [-395, 400], [-390, 300], [-300, 180], [-290, 20]],
  [BRIDGE_ENDS[1], [-55, 1530], [20, 1620], [160, 1680], [330, 1720]],
];

const smooth = (ring: readonly Point[], rounds: number): Point[] =>
  rounds === 0
    ? [...ring]
    : smooth(
        ring.flatMap(([ax, ay], i): Point[] => {
          const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
          return [
            [ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25],
            [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75],
          ];
        }),
        rounds - 1,
      );

export const distanceToSegment = (
  [x, y]: Point,
  [ax, ay]: Point,
  [bx, by]: Point,
): number => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(
    0,
    Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

export const distanceToPath = (point: Point, path: readonly Point[]): number =>
  Math.min(
    ...path.slice(1).map((b, i) => distanceToSegment(point, path[i] ?? b, b)),
  );

const inland = (point: Point, ring: readonly Point[]): number => {
  const [x, y] = point;
  let inside = false;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) {
      inside = !inside;
    }
  });
  const edge = distanceToPath(point, [...ring, ring[0] ?? point]);
  return inside ? edge : -edge;
};

export const city = smooth(CITY_COAST, 3);
const far = smooth(FAR_COAST, 3);

const ease = (t: number): number => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

const bump = (
  [x, y]: Point,
  [cx, cy]: Point,
  radius: number,
  height: number,
): number => height * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2);

const HILL_SCALE = 1.5;
export const SHORE_METRES = 5;

const TERRACE_METRES = { level: 145, blend: 45 };

const hillHeights = (
  raw: Terrain,
  [originX, originY]: Point,
  point: Point,
  onCity: number,
): { readonly height: number; readonly park: boolean } => {
  const [x, y] = point;
  const clamp = (v: number) => Math.max(-890, Math.min(890, v));
  const real = heightAt(raw, originX + clamp(x), originY + clamp(y));
  const summit = bump(point, [-330, -90], 320, 250);
  const hills = (Math.max(0, real) * HILL_SCALE + summit) * ease(onCity / 200);
  const parks =
    bump(point, [-370, 500], 150, 68) + bump(point, QUAY.coitTower, 150, 95);
  const green = parks * ease(onCity / 60);
  return {
    height: SHORE_METRES + Math.max(hills, green),
    park: green > hills && green > 6,
  };
};

export const ground = (
  raw: Terrain,
  origin: Point,
  point: Point,
): { readonly height: number; readonly park: boolean } => {
  const [x, y] = point;
  const onCity = inland(point, city);
  if (onCity > 0) {
    const natural = hillHeights(raw, origin, point, onCity);
    const [px, py] = SIGHTS.palace;
    const { level, blend } = TERRACE_METRES;
    const terraced =
      ease((level + blend - Math.hypot(x - px, y - py)) / blend) *
      ease(onCity / 25);
    if (terraced === 0) return natural;
    const floor = hillHeights(
      raw,
      origin,
      SIGHTS.palace,
      inland(SIGHTS.palace, city),
    ).height;
    return {
      height: natural.height + (floor - natural.height) * terraced,
      park: natural.park,
    };
  }
  const onFar = inland(point, far);
  if (onFar > 0) {
    const peaks =
      bump(point, [-90, 1450], 190, 66) +
      bump(point, [-480, 1700], 270, 170) +
      bump(point, [260, 1800], 230, 120);
    return { height: SHORE_METRES + peaks * ease(onFar / 90), park: true };
  }
  return { height: -4, park: false };
};

export const shoreDistance = (point: Point): number => inland(point, city);

export const isLand = (point: Point): boolean => shoreDistance(point) > 20;

// How far the painted rows of sf-district reach from the hill street.
const ROW_REACH_METRES = 68;

const clearOfStreetsAndSights = (point: Point): boolean =>
  distanceToPath(point, HILL_STREET) > ROW_REACH_METRES &&
  BRIDGE_ROADS.every((road) => distanceToPath(point, road) > 20) &&
  crossStreets.every((street) => distanceToPath(point, street) > 18) &&
  !SIGHT_NAMES.some((sight) => inSightZone(point, sight));

export const isClearOutline = (ring: readonly Point[]): boolean =>
  ring.every(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
    return Array.from({ length: count }, (_, n): Point => [
      ax + ((bx - ax) * n) / count,
      ay + ((by - ay) * n) / count,
    ]).every(clearOfStreetsAndSights);
  });

export const isBuildable = (point: Point): boolean =>
  shoreDistance(point) > 22 &&
  distanceToPath(point, HILL_STREET) > 72 &&
  BRIDGE_ROADS.every((road) => distanceToPath(point, road) > 30) &&
  clearOfStreetsAndSights(point) &&
  Math.hypot(
    point[0] - QUAY.ferryBuilding[0],
    point[1] - QUAY.ferryBuilding[1],
  ) > 170 &&
  Math.hypot(point[0] - QUAY.coitTower[0], point[1] - QUAY.coitTower[1]) > 110;
