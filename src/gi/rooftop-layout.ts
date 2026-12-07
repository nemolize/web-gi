export const MIN_X = -8;
export const MAX_X = 9;
export const MIN_Z = -30;
export const MAX_Z = 3.5;
const AVENUE_X = 0.5;

export const WIDE_ROAD_WIDTH = 0.9;
export const NARROW_ROAD_WIDTH = 0.4;
const WIDE_ROAD_SHARE = 0.3;
const MIN_SPAN = 0.25;
const MIN_LOT_SIDE = 0.2;

export type Rect = {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
};
export type Road = {
  readonly alongZ: boolean;
  readonly center: number;
  readonly width: number;
};
export type Building = {
  readonly footprint: Rect;
  readonly bodyHeight: number;
};
export type RooftopCityLayout = {
  readonly roads: readonly Road[];
  readonly buildings: readonly Building[];
};

export const HEIGHT_BANDS = [
  { min: 0, max: 0.3 },
  { min: 0.3, max: 0.8 },
  { min: 0.8, max: Infinity },
] as const;

export const roadRect = (road: Road): Rect =>
  road.alongZ
    ? {
        x0: road.center - road.width / 2,
        x1: road.center + road.width / 2,
        z0: MIN_Z,
        z1: MAX_Z,
      }
    : {
        x0: MIN_X,
        x1: MAX_X,
        z0: road.center - road.width / 2,
        z1: road.center + road.width / 2,
      };

export const makeRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
};

type Random = () => number;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const EMPTY_LOT_SHARE = 0.05;
const TARGET_X = 0.5;
const TARGET_Z = 0.5;
export const NEAR_CAMERA_RADIUS = 2.2;
const NEAR_CAMERA_MAX_HEIGHT = 0.22;
const SKYLINE_CORES = 3;

export const gaps = (
  roads: readonly Road[],
  min: number,
  max: number,
  minSpan = MIN_SPAN,
): [number, number][] => {
  const spans: [number, number][] = [];
  let from = min;
  for (const { center, width } of [...roads].sort(
    (a, b) => a.center - b.center,
  )) {
    if (center - width / 2 - from >= minSpan)
      spans.push([from, center - width / 2]);
    from = Math.max(from, center + width / 2);
  }
  if (max - from >= minSpan) spans.push([from, max]);
  return spans;
};

const sweepRoads = (
  random: Random,
  alongZ: boolean,
  start: number,
  startWidth: number,
  step: 1 | -1,
  min: number,
  max: number,
  blockLength: (at: number) => number,
): Road[] => {
  const roads: Road[] = [];
  let center = start;
  let width = startWidth;
  for (;;) {
    const next =
      random() < WIDE_ROAD_SHARE ? WIDE_ROAD_WIDTH : NARROW_ROAD_WIDTH;
    center += step * (width / 2 + blockLength(center) + next / 2);
    if (center < min || center > max) return roads;
    roads.push({ alongZ, center, width: next });
    width = next;
  }
};

const subdivide = (
  random: Random,
  rect: Rect,
  grain: number,
  out: Rect[],
): void => {
  const width = rect.x1 - rect.x0;
  const depth = rect.z1 - rect.z0;
  if (Math.max(width, depth) <= grain * 1.5) {
    out.push(rect);
    return;
  }
  const t = 0.4 + random() * 0.2;
  if (width >= depth) {
    const cut = rect.x0 + width * t;
    subdivide(random, { ...rect, x1: cut }, grain, out);
    subdivide(random, { ...rect, x0: cut }, grain, out);
  } else {
    const cut = rect.z0 + depth * t;
    subdivide(random, { ...rect, z1: cut }, grain, out);
    subdivide(random, { ...rect, z0: cut }, grain, out);
  }
};

const grainOf = (random: Random): number => {
  const kind = random();
  if (kind < 0.2) return 1.1 + random() * 0.7;
  if (kind < 0.55) return 0.55 + random() * 0.35;
  return 0.3 + random() * 0.2;
};

const makeSkyline = (random: Random): ((x: number, z: number) => number) => {
  const cores = Array.from({ length: SKYLINE_CORES }, () => ({
    x: MIN_X + 2 + random() * (MAX_X - MIN_X - 4),
    z: -6 - random() * 20,
    spread: 2.5 + random() * 2,
  }));
  return (x, z) =>
    Math.max(
      ...cores.map((core) =>
        Math.exp(
          -((x - core.x) ** 2 + (z - core.z) ** 2) / (2 * core.spread ** 2),
        ),
      ),
    );
};

const bodyHeightOf = (
  random: Random,
  footprint: Rect,
  skyline: (x: number, z: number) => number,
): number => {
  const cx = (footprint.x0 + footprint.x1) / 2;
  const cz = (footprint.z0 + footprint.z1) / 2;
  const area = (footprint.x1 - footprint.x0) * (footprint.z1 - footprint.z0);
  const core = skyline(cx, cz);
  const far = clamp01((1.2 - cz) / 12);
  const low = 0.1 + random() ** 1.5 * 0.28 + 0.2 * far * random();
  const tallChance = 0.1 + 0.8 * core;
  const tall =
    random() < tallChance
      ? (0.5 + random() ** 1.2 * 1.6) * (0.7 + 0.5 * Math.sqrt(area))
      : 0;
  const nearCamera =
    Math.hypot(
      Math.min(Math.max(TARGET_X, footprint.x0), footprint.x1) - TARGET_X,
      Math.min(Math.max(TARGET_Z, footprint.z0), footprint.z1) - TARGET_Z,
    ) <
    NEAR_CAMERA_RADIUS + 0.05;
  return nearCamera ? Math.min(low, NEAR_CAMERA_MAX_HEIGHT) : low + tall;
};

export const planRooftopCity = (random: Random): RooftopCityLayout => {
  const roads = [
    { alongZ: true, center: AVENUE_X, width: WIDE_ROAD_WIDTH },
    ...sweepRoads(
      random,
      true,
      AVENUE_X,
      WIDE_ROAD_WIDTH,
      1,
      MIN_X,
      MAX_X,
      () => 1.6 + random() * 1.6,
    ),
    ...sweepRoads(
      random,
      true,
      AVENUE_X,
      WIDE_ROAD_WIDTH,
      -1,
      MIN_X,
      MAX_X,
      () => 1.6 + random() * 1.6,
    ),
    ...sweepRoads(
      random,
      false,
      MAX_Z,
      0,
      -1,
      MIN_Z,
      MAX_Z,
      (z) => (1.4 + 2 * clamp01((MAX_Z - z) / 28)) * (0.8 + 0.4 * random()),
    ),
  ];
  const columns = gaps(
    roads.filter((road) => road.alongZ),
    MIN_X,
    MAX_X,
  );
  const rows = gaps(
    roads.filter((road) => !road.alongZ),
    MIN_Z,
    MAX_Z,
  );

  const skyline = makeSkyline(random);

  const buildings: Building[] = [];
  for (const [z0, z1] of rows) {
    for (const [x0, x1] of columns) {
      const lots: Rect[] = [];
      subdivide(random, { x0, x1, z0, z1 }, grainOf(random), lots);
      for (const lot of lots) {
        const gapX = 0.015 + random() * 0.03;
        const gapZ = 0.015 + random() * 0.03;
        const footprint = {
          x0: lot.x0 + gapX,
          x1: lot.x1 - gapX,
          z0: lot.z0 + gapZ,
          z1: lot.z1 - gapZ,
        };
        if (
          footprint.x1 - footprint.x0 < MIN_LOT_SIDE ||
          footprint.z1 - footprint.z0 < MIN_LOT_SIDE ||
          random() < EMPTY_LOT_SHARE
        )
          continue;

        const height = bodyHeightOf(random, footprint, skyline);
        buildings.push({ footprint, bodyHeight: height });
      }
    }
  }
  return { roads, buildings };
};

export const makeRooftopCityLayout = (seed = 519): RooftopCityLayout =>
  planRooftopCity(makeRandom(seed));
