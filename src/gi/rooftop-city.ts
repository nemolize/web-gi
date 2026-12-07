import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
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

type Vertex = readonly [number, number, number];

export type TriangleSink = {
  readonly positions: number[];
  readonly materialIds: number[];
};

const emitQuad = (
  sink: TriangleSink,
  materialId: number,
  a: Vertex,
  b: Vertex,
  c: Vertex,
  d: Vertex,
): void => {
  sink.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  sink.materialIds.push(materialId, materialId);
};

export const appendBox = (
  sink: TriangleSink,
  materialId: number,
  min: Vertex,
  max: Vertex,
): void => {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  emitQuad(
    sink,
    materialId,
    [x0, y1, z0],
    [x0, y1, z1],
    [x1, y1, z1],
    [x1, y1, z0],
  );
  emitQuad(
    sink,
    materialId,
    [x1, y0, z0],
    [x1, y1, z0],
    [x1, y1, z1],
    [x1, y0, z1],
  );
  emitQuad(
    sink,
    materialId,
    [x0, y0, z1],
    [x0, y1, z1],
    [x0, y1, z0],
    [x0, y0, z0],
  );
  emitQuad(
    sink,
    materialId,
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
    [x0, y0, z1],
  );
  emitQuad(
    sink,
    materialId,
    [x0, y0, z0],
    [x0, y1, z0],
    [x1, y1, z0],
    [x1, y0, z0],
  );
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export const makeRooftopCityMesh = (seed = 519): TriangleMesh => {
  const random = makeRandom(seed);
  const sink: TriangleSink = { positions: [], materialIds: [] };
  let nextAccent = 0;
  const accent = (): number => WALL_COUNT + (nextAccent++ % ACCENT_COUNT);
  const wall = (): number => Math.floor(random() * WALL_COUNT);

  emitQuad(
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
      if (column % 6 === 3 || row % 7 === 4 || random() < 0.05) continue;

      const width = 0.3 + random() * 0.12;
      const depth = 0.3 + random() * 0.12;
      const cx = x + PITCH / 2 + (random() - 0.5) * 0.04;
      const cz = z + PITCH / 2 + (random() - 0.5) * 0.04;
      const far = clamp01((1.2 - cz) / 12);
      const tower = far > 0.3 && random() < 0.06 ? 0.5 + random() * 0.7 : 0;
      const height = 0.12 + random() ** 1.5 * (0.25 + 1.1 * far) + tower;

      const style = random();
      const body = style < 0.14 ? accent() : wall();
      const min: Vertex = [cx - width / 2, 0, cz - depth / 2];
      const max: Vertex = [cx + width / 2, height, cz + depth / 2];
      appendBox(sink, body, min, max);

      let top = height;
      if (random() < 0.35) {
        const tierHeight = height * (0.12 + random() * 0.2);
        const inset = 0.05 + random() * 0.05;
        appendBox(
          sink,
          wall(),
          [min[0] + inset, top, min[2] + inset],
          [max[0] - inset, top + tierHeight, max[2] - inset],
        );
        top += tierHeight;
      }
      if (style >= 0.14 && style < 0.34) {
        appendBox(
          sink,
          accent(),
          [min[0] - 0.01, top, min[2] - 0.01],
          [max[0] + 0.01, top + 0.02, max[2] + 0.01],
        );
      } else if (random() < 0.3) {
        const size = 0.05 + random() * 0.05;
        const px = cx + (random() - 0.5) * (width - 2 * size);
        const pz = cz + (random() - 0.5) * (depth - 2 * size);
        appendBox(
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
