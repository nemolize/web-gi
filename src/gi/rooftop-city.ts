import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import type { TriangleSink, Vertex } from "@/gi/mesh-shapes";
import { appendQuad, appendStandingBox } from "@/gi/mesh-shapes";
import type { Rect, Road } from "@/gi/rooftop-layout";
import {
  gaps,
  makeRandom,
  MAX_X,
  MAX_Z,
  MIN_X,
  MIN_Z,
  planRooftopCity,
  roadRect,
  WIDE_ROAD_WIDTH,
} from "@/gi/rooftop-layout";
import type { Material } from "@/gi/scene";
import { TOKYO } from "@/gi/sky-model";

export type {
  Building,
  Rect,
  Road,
  RooftopCityLayout,
} from "@/gi/rooftop-layout";
export {
  HEIGHT_BANDS,
  makeRooftopCityLayout,
  NARROW_ROAD_WIDTH,
  NEAR_CAMERA_RADIUS,
  roadRect,
  WIDE_ROAD_WIDTH,
} from "@/gi/rooftop-layout";

export const ROOFTOP_CITY_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 14.5,
} as const;

const material = (r: number, g: number, b: number): Material => ({
  albedo: vec3(r, g, b),
  emission: vec3(0, 0, 0),
});

export const WALL_MATERIALS: readonly Material[] = [
  material(0.84, 0.84, 0.82),
  material(0.78, 0.79, 0.8),
  material(0.88, 0.86, 0.82),
];

export const ACCENT_MATERIALS: readonly Material[] = [
  material(0.8, 0.05, 0.04),
  material(0.05, 0.25, 0.85),
  material(0.9, 0.35, 0.03),
  material(0.08, 0.6, 0.15),
  material(0.9, 0.75, 0.04),
];

const PAVEMENT = material(0.62, 0.62, 0.6);
const ASPHALT = material(0.2, 0.2, 0.22);
const LANE_PAINT = material(0.9, 0.9, 0.85);
const WALL_COUNT = WALL_MATERIALS.length;
const ACCENT_COUNT = ACCENT_MATERIALS.length;
const PAVEMENT_ID = WALL_COUNT + ACCENT_COUNT;
const ASPHALT_ID = PAVEMENT_ID + 1;
const LANE_PAINT_ID = PAVEMENT_ID + 2;

const GROUND_EXTENT = 80;
const ASPHALT_LIFT = 0.001;
const LANE_PAINT_LIFT = 0.002;
const LANE_DASH = 0.22;
const LANE_PERIOD = 0.42;
const LANE_WIDTH = 0.025;

const ACCENT_BODY_SHARE = 0.14;
const ACCENT_BAND_SHARE = 0.2;
const TIER_SHARE = 0.35;
const BAND_THICKNESS = 0.02;
const BAND_OVERHANG = 0.01;
const TALL_BODY = 0.8;

const appendFlat = (
  sink: TriangleSink,
  materialId: number,
  { x0, x1, z0, z1 }: Rect,
  y: number,
): void => {
  appendQuad(
    sink,
    materialId,
    [x0, y, z0],
    [x0, y, z1],
    [x1, y, z1],
    [x1, y, z0],
  );
};

const appendRoads = (sink: TriangleSink, roads: readonly Road[]): void => {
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
  for (const road of roads) {
    const rect = roadRect(road);
    const half = road.width / 2;
    const dashes = road.width >= WIDE_ROAD_WIDTH;
    const spans = road.alongZ ? rows : columns;
    if (road.alongZ) appendFlat(sink, ASPHALT_ID, rect, ASPHALT_LIFT);
    else
      for (const [x0, x1] of columns)
        appendFlat(sink, ASPHALT_ID, { ...rect, x0, x1 }, ASPHALT_LIFT);
    if (!dashes) continue;
    for (const [from, to] of spans)
      for (let at = from + 0.1; at + LANE_DASH < to - 0.1; at += LANE_PERIOD) {
        const dash = road.alongZ
          ? {
              x0: road.center - LANE_WIDTH / 2,
              x1: road.center + LANE_WIDTH / 2,
              z0: at,
              z1: at + LANE_DASH,
            }
          : {
              x0: at,
              x1: at + LANE_DASH,
              z0: road.center - LANE_WIDTH / 2,
              z1: road.center + LANE_WIDTH / 2,
            };
        if (half > LANE_WIDTH)
          appendFlat(sink, LANE_PAINT_ID, dash, LANE_PAINT_LIFT);
      }
  }
};

export const makeRooftopCityMesh = (seed = 519): TriangleMesh => {
  const random = makeRandom(seed);
  const { roads, buildings } = planRooftopCity(random);
  const sink: TriangleSink = { positions: [], materialIds: [] };
  let nextAccent = 0;
  const accent = (): number => WALL_COUNT + (nextAccent++ % ACCENT_COUNT);
  const wall = (): number => Math.floor(random() * WALL_COUNT);

  appendQuad(
    sink,
    PAVEMENT_ID,
    [-GROUND_EXTENT, 0, -GROUND_EXTENT],
    [-GROUND_EXTENT, 0, GROUND_EXTENT],
    [GROUND_EXTENT, 0, GROUND_EXTENT],
    [GROUND_EXTENT, 0, -GROUND_EXTENT],
  );
  appendRoads(sink, roads);

  for (const { footprint, bodyHeight: height } of buildings) {
    const style = random();
    const accentBody = style < ACCENT_BODY_SHARE;
    const accentBand =
      !accentBody && style < ACCENT_BODY_SHARE + ACCENT_BAND_SHARE;
    const min: Vertex = [footprint.x0, 0, footprint.z0];
    const max: Vertex = [footprint.x1, height, footprint.z1];
    appendStandingBox(sink, accentBody ? accent() : wall(), min, max);

    let top = height;
    let roof = footprint;
    if (accentBand) {
      appendStandingBox(
        sink,
        accent(),
        [footprint.x0 - BAND_OVERHANG, top, footprint.z0 - BAND_OVERHANG],
        [
          footprint.x1 + BAND_OVERHANG,
          top + BAND_THICKNESS,
          footprint.z1 + BAND_OVERHANG,
        ],
      );
      top += BAND_THICKNESS;
    }
    const tiers = height >= TALL_BODY ? 1 + Math.floor(random() * 3) : 0;
    for (
      let tier = 0;
      tier < Math.max(tiers, random() < TIER_SHARE ? 1 : 0);
      tier++
    ) {
      const inset = Math.min(
        0.05 + random() * 0.05,
        (Math.min(roof.x1 - roof.x0, roof.z1 - roof.z0) - 0.12) / 2,
      );
      if (inset < 0.02) break;
      const tierHeight = height * (0.12 + random() * 0.2);
      roof = {
        x0: roof.x0 + inset,
        x1: roof.x1 - inset,
        z0: roof.z0 + inset,
        z1: roof.z1 - inset,
      };
      appendStandingBox(
        sink,
        wall(),
        [roof.x0, top, roof.z0],
        [roof.x1, top + tierHeight, roof.z1],
      );
      top += tierHeight;
    }
    if (!accentBand && random() < 0.3) {
      const size = Math.min(
        0.05 + random() * 0.05,
        Math.min(roof.x1 - roof.x0, roof.z1 - roof.z0) / 2,
      );
      const px =
        (roof.x0 + size + roof.x1 - size) / 2 +
        (random() - 0.5) * (roof.x1 - roof.x0 - 2 * size);
      const pz =
        (roof.z0 + size + roof.z1 - size) / 2 +
        (random() - 0.5) * (roof.z1 - roof.z0 - 2 * size);
      appendStandingBox(
        sink,
        random() < 0.5 ? accent() : wall(),
        [px - size, top, pz - size],
        [px + size, top + size * 1.2, pz + size],
      );
    }
  }

  return {
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [
      ...WALL_MATERIALS,
      ...ACCENT_MATERIALS,
      PAVEMENT,
      ASPHALT,
      LANE_PAINT,
    ],
  };
};
