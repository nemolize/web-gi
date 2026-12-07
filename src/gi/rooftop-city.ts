import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import type { TriangleSink, Vertex } from "@/gi/mesh-shapes";
import { appendQuad, appendStandingBox } from "@/gi/mesh-shapes";
import type { Material } from "@/gi/scene";
import { TOKYO } from "@/gi/sky-model";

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

const STREET = material(0.5, 0.5, 0.52);
const WALL_COUNT = WALL_MATERIALS.length;
const ACCENT_COUNT = ACCENT_MATERIALS.length;
const STREET_ID = WALL_COUNT + ACCENT_COUNT;

const PITCH = 0.5;
const MIN_X = -8;
const MAX_X = 9;
const MIN_Z = -30;
const MAX_Z = 3.5;
const GROUND_EXTENT = 80;

const makeRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const ACCENT_BODY_SHARE = 0.14;
const ACCENT_BAND_SHARE = 0.2;
const TIER_SHARE = 0.35;
const BAND_THICKNESS = 0.02;
const BAND_OVERHANG = 0.01;
const AVENUE_COLUMN_PERIOD = 6;
const AVENUE_ROW_PERIOD = 7;
const EMPTY_PLOT_SHARE = 0.05;
const TARGET_X = 0.5;
const TARGET_Z = 0.5;
export const NEAR_CAMERA_RADIUS = 2.2;
const NEAR_CAMERA_MAX_HEIGHT = 0.25;

const isAvenueCell = (column: number, row: number): boolean =>
  column % AVENUE_COLUMN_PERIOD === 3 || row % AVENUE_ROW_PERIOD === 4;

export const makeRooftopCityMesh = (seed = 519): TriangleMesh => {
  const random = makeRandom(seed);
  const sink: TriangleSink = { positions: [], materialIds: [] };
  let nextAccent = 0;
  const accent = (): number => WALL_COUNT + (nextAccent++ % ACCENT_COUNT);
  const wall = (): number => Math.floor(random() * WALL_COUNT);

  appendQuad(
    sink,
    STREET_ID,
    [-GROUND_EXTENT, 0, -GROUND_EXTENT],
    [-GROUND_EXTENT, 0, GROUND_EXTENT],
    [GROUND_EXTENT, 0, GROUND_EXTENT],
    [GROUND_EXTENT, 0, -GROUND_EXTENT],
  );

  for (let z = MIN_Z; z < MAX_Z; z += PITCH) {
    for (let x = MIN_X; x < MAX_X; x += PITCH) {
      const column = Math.round((x - MIN_X) / PITCH);
      const row = Math.round((z - MIN_Z) / PITCH);
      if (isAvenueCell(column, row) || random() < EMPTY_PLOT_SHARE) continue;

      const width = 0.3 + random() * 0.12;
      const depth = 0.3 + random() * 0.12;
      const cx = x + PITCH / 2 + (random() - 0.5) * 0.04;
      const cz = z + PITCH / 2 + (random() - 0.5) * 0.04;
      const far = clamp01((1.2 - cz) / 12);
      const tower = far > 0.3 && random() < 0.06 ? 0.5 + random() * 0.7 : 0;
      const tall = 0.12 + random() ** 1.5 * (0.25 + 1.1 * far) + tower;
      const nearCamera =
        Math.hypot(cx - TARGET_X, cz - TARGET_Z) < NEAR_CAMERA_RADIUS + PITCH;
      const height = nearCamera ? Math.min(tall, NEAR_CAMERA_MAX_HEIGHT) : tall;

      const style = random();
      const accentBody = style < ACCENT_BODY_SHARE;
      const accentBand =
        !accentBody && style < ACCENT_BODY_SHARE + ACCENT_BAND_SHARE;
      const min: Vertex = [cx - width / 2, 0, cz - depth / 2];
      const max: Vertex = [cx + width / 2, height, cz + depth / 2];
      appendStandingBox(sink, accentBody ? accent() : wall(), min, max);

      let top = height;
      let roofMin: Vertex = min;
      let roofMax: Vertex = max;
      if (accentBand) {
        appendStandingBox(
          sink,
          accent(),
          [min[0] - BAND_OVERHANG, top, min[2] - BAND_OVERHANG],
          [
            max[0] + BAND_OVERHANG,
            top + BAND_THICKNESS,
            max[2] + BAND_OVERHANG,
          ],
        );
        top += BAND_THICKNESS;
      }
      if (random() < TIER_SHARE) {
        const tierHeight = height * (0.12 + random() * 0.2);
        const inset = 0.05 + random() * 0.05;
        roofMin = [min[0] + inset, 0, min[2] + inset];
        roofMax = [max[0] - inset, 0, max[2] - inset];
        appendStandingBox(
          sink,
          wall(),
          [roofMin[0], top, roofMin[2]],
          [roofMax[0], top + tierHeight, roofMax[2]],
        );
        top += tierHeight;
      }
      if (!accentBand && random() < 0.3) {
        const size = Math.min(
          0.05 + random() * 0.05,
          Math.min(roofMax[0] - roofMin[0], roofMax[2] - roofMin[2]) / 2,
        );
        const px =
          (roofMin[0] + size + roofMax[0] - size) / 2 +
          (random() - 0.5) * (roofMax[0] - roofMin[0] - 2 * size);
        const pz =
          (roofMin[2] + size + roofMax[2] - size) / 2 +
          (random() - 0.5) * (roofMax[2] - roofMin[2] - 2 * size);
        appendStandingBox(
          sink,
          random() < 0.5 ? accent() : wall(),
          [px - size, top, pz - size],
          [px + size, top + size * 1.2, pz + size],
        );
      }
    }
  }

  return {
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [...WALL_MATERIALS, ...ACCENT_MATERIALS, STREET],
  };
};
