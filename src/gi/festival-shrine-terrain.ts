import { materialId, MATERIALS } from "@/gi/festival-shrine-materials";
import type { Builder, Point, ShapeSink } from "@/gi/festival-shrine-shapes";
import {
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  jitter,
} from "@/gi/festival-shrine-shapes";
import { nearWater, PONDS, STREAM_PATHS } from "@/gi/festival-shrine-water";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

const smooth = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const CORE = [-42, 42, -82, 38] as const;
const ROAD_HALF_WIDTH = 12;
const RISE_DISTANCE = 26;
const RELIEF = 4.2;

const coreDistance = (x: number, z: number): number => {
  const dx = Math.max(CORE[0] - x, 0, x - CORE[1]);
  const dz = Math.max(CORE[2] - z, 0, z - CORE[3]);
  return Math.hypot(dx, dz);
};

const waterDistance = (x: number, z: number): number => {
  let best = Infinity;
  for (const pond of PONDS)
    best = Math.min(
      best,
      (Math.hypot((x - pond.cx) / pond.rx, (z - pond.cz) / pond.rz) - 1) *
        Math.min(pond.rx, pond.rz),
    );
  for (const { path, width } of STREAM_PATHS)
    for (const [px, , pz] of path)
      best = Math.min(best, Math.hypot(px - x, pz - z) - width / 2);
  return best;
};

const relief = (x: number, z: number): number => {
  const broad =
    Math.sin(x / 23 + 1.3) * Math.cos(z / 31 + 0.4) * 0.55 +
    Math.sin(x / 13 + z / 17 + 2) * 0.3 +
    Math.cos(x / 41 - z / 27 + 0.7) * 0.35;
  return Math.max(0, broad - 0.12) * RELIEF;
};

export const terrainHeight = (x: number, z: number): number => {
  const away = Math.min(
    coreDistance(x, z),
    z > CORE[3] ? Math.max(0, Math.abs(x) - ROAD_HALF_WIDTH) : Infinity,
  );
  const rise = smooth(0, RISE_DISTANCE, away);
  if (rise === 0) return 0;
  return (
    rise * smooth(2, 14, waterDistance(x, z)) * padMask(x, z) * relief(x, z)
  );
};

export type Pad = readonly [number, number, number];

export const ESTATE_PADS: readonly Pad[] = [
  [-19, 50, 8],
  [27, 46, 8],
  [-25, 96, 8],
  [26, 88, 8],
  [-26, 140, 8],
  [24, 138, 8],
  [-25, 176, 8],
  [18, 178, 8],
  [-18, 86, 7],
  [14.5, 76, 7],
  [-16.5, 128, 7],
  [19, 122, 7],
  [-17, 152, 7],
  [18, 158, 7],
  [-17.5, 190, 7],
  [19, 186, 8],
];

type StreetSpec = {
  readonly x: number;
  readonly zMin: number;
  readonly spacing: number;
};

const TOWN_JOIN_Z = 114;
const TOWN_END_Z = 196;
const TOWN_FRONTAGE = 7.5;
const TOWN_PAD_RADIUS = 6.5;
const TOWN_STEP = 6;

const TOWN_STREET_SPECS: readonly StreetSpec[] = [
  ...([-57, -75, -93, 58, 76, 94] as const).map((x): StreetSpec => ({
    x,
    zMin: TOWN_JOIN_Z,
    spacing: 15,
  })),
  ...([-112, -130, 112, 130] as const).map((x): StreetSpec => ({
    x,
    zMin: -85,
    spacing: 20,
  })),
];

export type TownSite = {
  readonly pad: Pad;
  readonly toward: 1 | -1;
  readonly streetX: number;
};

type Point2 = readonly [number, number];

const dryRun = (
  x: number,
  from: number,
  limit: number,
  step: number,
): Point2[] => {
  const points: Point2[] = [];
  for (let z = from; step > 0 ? z <= limit : z >= limit; z += step) {
    if (nearWater(x, z, 3)) break;
    points.push([x, z]);
  }
  return points;
};

const streetPoints = ({ x, zMin }: StreetSpec): Point2[] => [
  ...dryRun(x, TOWN_JOIN_Z - TOWN_STEP, zMin, -TOWN_STEP).reverse(),
  ...dryRun(x, TOWN_JOIN_Z, TOWN_END_Z, TOWN_STEP),
];

const CROSS_STREET_FROM = 94;
const CROSS_STREET_TO = 130;

export const TOWN_STREETS: readonly (readonly Point2[])[] = [
  ...TOWN_STREET_SPECS.map(streetPoints),
  ...([-1, 1] as const).map((side): Point2[] => {
    const points: Point2[] = [];
    for (let x = CROSS_STREET_FROM; x <= CROSS_STREET_TO; x += TOWN_STEP) {
      if (nearWater(side * x, TOWN_JOIN_Z, 3)) break;
      points.push([side * x, TOWN_JOIN_Z]);
    }
    return points;
  }),
].filter((points) => points.length >= 2);

export const TOWN_SITES: readonly TownSite[] = TOWN_STREET_SPECS.flatMap(
  (spec) => {
    const street = streetPoints(spec);
    const first = street[0];
    const last = street[street.length - 1];
    if (first === undefined || last === undefined) return [];
    const sites: TownSite[] = [];
    for (const side of [-1, 1] as const)
      for (let z = first[1] + 14; z <= last[1] - 4; z += spec.spacing) {
        if (Math.abs(z - TOWN_JOIN_Z) < 10) continue;
        const x = spec.x + side * TOWN_FRONTAGE;
        const clear =
          !nearWater(x, z, TOWN_PAD_RADIUS) &&
          ESTATE_PADS.every(
            ([px, pz, r]) =>
              Math.hypot(x - px, z - pz) > r + TOWN_PAD_RADIUS + 1,
          );
        if (clear)
          sites.push({
            pad: [x, z, TOWN_PAD_RADIUS],
            toward: side < 0 ? 1 : -1,
            streetX: spec.x,
          });
      }
    return sites;
  },
);

export const PADS: readonly Pad[] = [
  ...ESTATE_PADS,
  ...TOWN_SITES.map(({ pad }) => pad),
];

export const padPathPoints = ([px, pz]: Pad): (readonly [number, number])[] => {
  const side = px < 0 ? -1 : 1;
  const roadX = side * 5.4;
  const steps = Math.max(2, Math.round(Math.abs(px - roadX) / 2.5));
  return Array.from(
    { length: steps + 1 },
    (_, i): readonly [number, number] => {
      const t = i / steps;
      return [px + (roadX - px) * t, pz + 1.2 * Math.sin(Math.PI * t * 2)];
    },
  );
};

const padMask = (x: number, z: number): number =>
  PADS.reduce(
    (mask, [px, pz, r]) =>
      Math.min(mask, smooth(r, r + 10, Math.hypot(x - px, z - pz))),
    1,
  );

// Covers the 6 m terrain mesh's interpolation error (measured up to ~9 cm).
const ROAD_LIFT = 0.22;

const AREA = [-150, 150, -105, 200] as const;
const CELL = 6;
const FLOOR = 0.0005;

const pushVertex = (
  sink: ShapeSink,
  x: number,
  z: number,
  lift: number,
): void => {
  const h = (a: number, b: number): number => terrainHeight(a, b);
  const e = 0.6;
  const nx = h(x - e, z) - h(x + e, z);
  const nz = h(x, z - e) - h(x, z + e);
  const length = Math.hypot(nx, 2 * e, nz);
  sink.positions.push(x, h(x, z) + lift, z);
  sink.normals.push(nx / length, (2 * e) / length, nz / length);
};

export const appendTerrain = ({ sink }: Builder): void => {
  const material = materialId("hill");
  const columns = Math.round((AREA[1] - AREA[0]) / CELL);
  const rows = Math.round((AREA[3] - AREA[2]) / CELL);
  const heights = (i: number, j: number): number =>
    terrainHeight(AREA[0] + i * CELL, AREA[2] + j * CELL);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const corners = [
        heights(i, j),
        heights(i + 1, j),
        heights(i + 1, j + 1),
        heights(i, j + 1),
      ];
      if (Math.max(...corners) < FLOOR) continue;
      const x0 = AREA[0] + i * CELL;
      const z0 = AREA[2] + j * CELL;
      const quad: readonly (readonly [number, number])[] =
        (i + j) % 2 === 0
          ? [
              [x0, z0],
              [x0, z0 + CELL],
              [x0 + CELL, z0 + CELL],
              [x0, z0],
              [x0 + CELL, z0 + CELL],
              [x0 + CELL, z0],
            ]
          : [
              [x0, z0],
              [x0, z0 + CELL],
              [x0 + CELL, z0],
              [x0 + CELL, z0],
              [x0, z0 + CELL],
              [x0 + CELL, z0 + CELL],
            ];
      for (const [x, z] of quad) pushVertex(sink, x, z, 0.01);
      sink.materialIds.push(material, material);
    }
};

export type Curve = {
  readonly amplitude: number;
  readonly wavelength: number;
  readonly phase: number;
};

export const curveOffset = (curve: Curve, along: number): number =>
  curve.amplitude *
  (Math.sin(along / curve.wavelength + curve.phase) +
    0.45 * Math.sin((2.3 * along) / curve.wavelength + 2 * curve.phase + 1));

export const curveSlope = (curve: Curve, along: number): number =>
  (curve.amplitude / curve.wavelength) *
  (Math.cos(along / curve.wavelength + curve.phase) +
    1.035 * Math.cos((2.3 * along) / curve.wavelength + 2 * curve.phase + 1));

export const appendRibbon = (
  { sink }: Builder,
  points: readonly (readonly [number, number])[],
  halfWidth: number,
): void => {
  const material = materialId("gravel");
  const edge = (
    [x, z]: readonly [number, number],
    next: readonly [number, number],
    side: number,
  ): Point => {
    const dx = next[0] - x;
    const dz = next[1] - z;
    const length = Math.hypot(dx, dz) || 1;
    const px = x + (-dz / length) * halfWidth * side;
    const pz = z + (dx / length) * halfWidth * side;
    return [px, terrainHeight(px, pz) + ROAD_LIFT, pz];
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === undefined || b === undefined) continue;
    const c = points[i + 2] ?? ([2 * b[0] - a[0], 2 * b[1] - a[1]] as const);
    appendQuadFacing(
      sink,
      material,
      edge(a, b, 1),
      edge(a, b, -1),
      edge(b, c, -1),
      edge(b, c, 1),
      [0, 1, 0],
    );
  }
};

const BOULDER_SUBDIVISIONS = 1;

export const appendBoulder = (
  { sink, random }: Builder,
  x: number,
  z: number,
  radius: number,
): void => {
  const base = icosphere(
    vec3(0, 0, 0),
    1,
    BOULDER_SUBDIVISIONS,
    MATERIALS.rock,
    true,
  );
  const phase = random() * 10;
  const squash = 0.55 + random() * 0.3;
  const stretch = 0.8 + random() * 0.6;
  const positions = base.positions.map((value, index, all) => {
    const axis = index % 3;
    const start = index - axis;
    const px = all[start] ?? 0;
    const py = all[start + 1] ?? 0;
    const pz = all[start + 2] ?? 0;
    const bump =
      0.82 +
      0.18 * Math.sin(3.1 * px + phase) * Math.cos(2.7 * pz + 1.7 * py) +
      0.1 * Math.sin(5.3 * py + 2 * px + phase);
    return (
      value * bump * radius * (axis === 0 ? stretch : axis === 1 ? squash : 1)
    );
  });
  appendShadedMesh(
    sink,
    materialId("rock"),
    { ...base, positions: Float32Array.from(positions) },
    [x, terrainHeight(x, z) + radius * squash * 0.55, z],
  );
};

export const appendConifer = (
  { sink, random }: Builder,
  x: number,
  z: number,
  height: number,
): void => {
  const ground = terrainHeight(x, z);
  const width = height * (0.2 + random() * 0.06);
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: ground,
    y1: ground + height * 0.3,
    r0: 0.28,
    r1: 0.2,
    sides: 5,
  });
  for (const [low, high, scale] of [
    [0.18, 0.62, 1],
    [0.45, 0.85, 0.72],
    [0.7, 1, 0.45],
  ] as const)
    appendFrustum(sink, materialId("cedar"), {
      cx: x + jitter(random, 0.1),
      cz: z + jitter(random, 0.1),
      y0: ground + height * low,
      y1: ground + height * high,
      r0: width * scale * 1.6,
      r1: 0.05,
      sides: 6,
      smooth: true,
    });
};

export const appendBroadleaf = (
  { sink, random }: Builder,
  x: number,
  z: number,
  height: number,
  leaf: "blossom" | "blossomB" | "maple" | "reed",
): void => {
  const ground = terrainHeight(x, z);
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: ground,
    y1: ground + height * 0.55,
    r0: height * 0.05,
    r1: height * 0.03,
    sides: 6,
    smooth: true,
  });
  for (let i = 0; i < 3; i++) {
    const radius = height * (0.26 + random() * 0.08);
    const angle = random() * Math.PI * 2;
    const spread = i === 0 ? 0 : height * 0.18;
    appendShadedMesh(
      sink,
      materialId(leaf),
      icosphere(vec3(0, 0, 0), radius, 1, MATERIALS[leaf], true),
      [
        x + spread * Math.cos(angle),
        ground + height * (0.62 + 0.1 * i),
        z + spread * Math.sin(angle),
      ],
    );
  }
};
