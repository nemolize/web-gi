import {
  AVENUE,
  MAP_X,
  MAP_Z_NORTH,
  MAP_Z_SOUTH,
  millHillRaw,
  MILLS,
} from "@/gi/festival-shrine-map";
import { materialId, MATERIALS } from "@/gi/festival-shrine-materials";
import type { Builder, Point } from "@/gi/festival-shrine-shapes";
import {
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  jitter,
} from "@/gi/festival-shrine-shapes";
import {
  PONDS,
  STREAM_PATHS,
  WATER_LEVEL,
  waterSignedDistance,
} from "@/gi/festival-shrine-water";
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

const pondDistance = (x: number, z: number): number => {
  let best = Infinity;
  for (const pond of PONDS)
    best = Math.min(
      best,
      (Math.hypot((x - pond.cx) / pond.rx, (z - pond.cz) / pond.rz) - 1) *
        Math.min(pond.rx, pond.rz),
    );
  return best;
};

const waterDistance = (x: number, z: number): number => {
  let best = pondDistance(x, z);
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
  const hill = millHillRaw(x, z);
  if (rise === 0 && hill < 1e-4) return 0;
  const mask = padMask(x, z);
  const brookHill = hill * mask * smooth(1, 6, pondDistance(x, z));
  if (rise === 0) return brookHill;
  return (
    brookHill + rise * smooth(2, 14, waterDistance(x, z)) * mask * relief(x, z)
  );
};

export type Pad = readonly [number, number, number];

export const ESTATE_PADS: readonly Pad[] = [
  [-48, -8, 8],
  [48, -12, 8],
  [-42, -23, 7],
  [42, -22, 7],
];

const MILL_PAD_RADIUS = 5;

export const PADS: readonly Pad[] = [
  ...ESTATE_PADS,
  ...MILLS.map(([x, z]): Pad => [x, z, MILL_PAD_RADIUS]),
];

const AVENUE_Z = AVENUE.z;
const AVENUE_HALF_WIDTH = AVENUE.halfWidth;

export const padPathPoints = ([px, pz]: Pad): (readonly [number, number])[] => {
  const edge = AVENUE_Z + Math.sign(pz - AVENUE_Z) * AVENUE_HALF_WIDTH;
  const steps = Math.max(2, Math.round(Math.abs(pz - edge) / 2.5));
  return Array.from(
    { length: steps + 1 },
    (_, i): readonly [number, number] => {
      const t = i / steps;
      return [px + 1.2 * Math.sin(Math.PI * t * 2), pz + (edge - pz) * t];
    },
  );
};

const AVENUE_VERGE = 1.5;
const AVENUE_RAMP = 8;

const padMask = (x: number, z: number): number =>
  PADS.reduce(
    (mask, [px, pz, r]) =>
      Math.min(mask, smooth(r, r + 10, Math.hypot(x - px, z - pz))),
    smooth(
      AVENUE.halfWidth + AVENUE_VERGE,
      AVENUE.halfWidth + AVENUE_VERGE + AVENUE_RAMP,
      Math.abs(z - AVENUE.z),
    ),
  );

// Covers the 6 m terrain mesh's interpolation error (measured up to ~9 cm).
const ROAD_LIFT = 0.22;

const CELL = 1.5;
const BANK_BASE = 1.2;
const BANK_PER_METRE = 1.2;
const BED_DEPTH = 0.6;
const BED_RAMP = 1.5;
const HILL_SURFACE = 0.05;

export const groundHeight = (x: number, z: number): number => {
  const base = terrainHeight(x, z);
  const d = waterSignedDistance(x, z);
  if (d < 0) return WATER_LEVEL - BED_DEPTH * smooth(0, BED_RAMP, -d);
  const bank = BANK_BASE + BANK_PER_METRE * base;
  return WATER_LEVEL + (base - WATER_LEVEL) * smooth(0, bank, d);
};

export const appendTerrain = ({ sink }: Builder): void => {
  const columns = Math.round((2 * MAP_X) / CELL);
  const rows = Math.round((MAP_Z_SOUTH - MAP_Z_NORTH) / CELL);
  const stride = columns + 1;
  const heights = new Float32Array(stride * (rows + 1));
  const raised = new Uint8Array(stride * (rows + 1));
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const x = -MAP_X + i * CELL;
      const z = MAP_Z_NORTH + j * CELL;
      heights[j * stride + i] = groundHeight(x, z);
      raised[j * stride + i] = terrainHeight(x, z) > HILL_SURFACE ? 1 : 0;
    }
  const at = (i: number, j: number): number =>
    heights[
      Math.min(rows, Math.max(0, j)) * stride +
        Math.min(columns, Math.max(0, i))
    ] ?? 0;
  const push = (i: number, j: number): void => {
    const nx = at(i - 1, j) - at(i + 1, j);
    const nz = at(i, j - 1) - at(i, j + 1);
    const length = Math.hypot(nx, 2 * CELL, nz);
    sink.positions.push(-MAP_X + i * CELL, at(i, j), MAP_Z_NORTH + j * CELL);
    sink.normals.push(nx / length, (2 * CELL) / length, nz / length);
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const hill =
        (raised[j * stride + i] ?? 0) + (raised[(j + 1) * stride + i + 1] ?? 0);
      const material = materialId(hill > 0 ? "hill" : "ground");
      const corners: readonly (readonly [number, number])[] =
        (i + j) % 2 === 0
          ? [
              [i, j],
              [i, j + 1],
              [i + 1, j + 1],
              [i, j],
              [i + 1, j + 1],
              [i + 1, j],
            ]
          : [
              [i, j],
              [i, j + 1],
              [i + 1, j],
              [i + 1, j],
              [i, j + 1],
              [i + 1, j + 1],
            ];
      for (const [ci, cj] of corners) push(ci, cj);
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
