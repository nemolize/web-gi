import { hillHeight } from "@/gi/festival-shrine-hills";
import {
  materialId,
  MATERIALS,
  WATER_ID,
} from "@/gi/festival-shrine-materials";
import type { Builder, Point } from "@/gi/festival-shrine-shapes";
import {
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  appendTriangleFacing,
  jitter,
} from "@/gi/festival-shrine-shapes";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

export const WATER_LEVEL = -0.2;
const ISLAND_LEVEL = 0.1;
const RIVER_MOUNTAIN_CUT = 0.3;

export type Blob = {
  readonly cx: number;
  readonly cz: number;
  readonly rx: number;
  readonly rz: number;
  readonly amps: readonly [number, number, number];
  readonly phases: readonly [number, number, number];
};

const blob = (
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  k: number,
): Blob => ({
  cx,
  cz,
  rx,
  rz,
  amps: [0.12, 0.08, 0.05],
  phases: [k, k * 1.7 + 1, k * 2.3 + 2],
});

export const PONDS: readonly Blob[] = [
  {
    cx: 17,
    cz: -8,
    rx: 8.6,
    rz: 7.5,
    amps: [0.14, 0.09, 0.05],
    phases: [0.4, 1.9, 3.1],
  },
  {
    cx: -26,
    cz: -14,
    rx: 9,
    rz: 6.5,
    amps: [0.12, 0.1, 0.06],
    phases: [2.2, 0.7, 4.1],
  },
  {
    cx: 22,
    cz: -30,
    rx: 9,
    rz: 7,
    amps: [0.13, 0.08, 0.07],
    phases: [1.1, 2.8, 0.2],
  },
  {
    cx: -29,
    cz: -30,
    rx: 6.5,
    rz: 5,
    amps: [0.15, 0.07, 0.05],
    phases: [3.3, 1.2, 2.6],
  },
  blob(-46, -56, 12, 17, 0.5),
  blob(46, -56, 12, 17, 2.1),
  blob(-68, -4, 13, 52, 0.9),
  blob(68, -4, 13, 52, 2.7),
  blob(-31, 49, 17, 6.5, 1.3),
  blob(31, 49, 17, 6.5, 4),
  blob(-17, 15.5, 8, 3.8, 0.7),
  blob(17, 15.5, 8, 3.8, 1.7),
  blob(-17.5, 25, 3.4, 2.3, 3.2),
  blob(17.5, 25, 3.4, 2.3, 4.2),
  blob(-31, 18.5, 4.6, 3.3, 0.8),
  blob(31, 18.5, 4.6, 3.3, 2.8),
  blob(-42, 29.2, 2, 1.4, 0.3),
  blob(42, 29.2, 2, 1.4, 1.3),
];

export const GARDEN_PONDS = 4;

export const ISLANDS: readonly Blob[] = [
  {
    cx: 17,
    cz: -8,
    rx: 4,
    rz: 3.3,
    amps: [0.1, 0.08, 0.04],
    phases: [0.9, 2.4, 1.3],
  },
  {
    cx: 22,
    cz: -30,
    rx: 3,
    rz: 2.5,
    amps: [0.12, 0.06, 0.05],
    phases: [2.0, 0.5, 3.4],
  },
];

type Stream = {
  readonly points: readonly (readonly [number, number])[];
  readonly width: number;
};

export const STREAMS: readonly Stream[] = [
  {
    points: [
      [11, -9.5],
      [8, -11],
      [5.2, -12.9],
      [2.6, -14.7],
      [0, -15],
      [-3.5, -15.3],
      [-7.5, -14.5],
      [-12, -14.9],
      [-16, -14.5],
      [-21, -14.2],
    ],
    width: 2.4,
  },
  {
    points: [
      [18, -11.5],
      [18.7, -15],
      [19.4, -19],
      [20.8, -22.5],
      [21.6, -26],
    ],
    width: 2,
  },
  {
    points: [
      [-26.5, -17],
      [-27.3, -20.5],
      [-28.2, -24],
      [-28.8, -27.5],
    ],
    width: 1.8,
  },
  {
    points: [
      [-32, -14.5],
      [-34.5, -16],
    ],
    width: 2.2,
  },
  {
    points: [
      [25, -9],
      [28.5, -9.6],
    ],
    width: 2.2,
  },
  {
    points: [
      [-55, -102],
      [-56, -94],
      [-58, -86],
      [-61, -78],
      [-64, -70],
      [-66, -62],
      [-67, -56],
    ],
    width: 4.4,
  },
  {
    points: [
      [-26, -104],
      [-28, -96],
      [-31, -88],
      [-35, -80],
      [-39, -74],
      [-42, -71],
    ],
    width: 4,
  },
  {
    points: [
      [70, -102],
      [69, -94],
      [68, -86],
      [67, -78],
      [67, -70],
      [67, -62],
      [67, -56],
    ],
    width: 4.4,
  },
  {
    points: [
      [32, -104],
      [34, -96],
      [37, -88],
      [40, -80],
      [43, -74],
      [45, -71],
    ],
    width: 4,
  },
  {
    points: [
      [0, -104],
      [-8, -100],
      [-18, -95],
      [-29, -91],
      [-34, -87.5],
      [-39, -84],
      [-43, -78.7],
      [-45, -76],
    ],
    width: 4.8,
  },
  {
    points: [
      [0, -104],
      [8, -100],
      [18, -95],
      [29, -91],
      [34, -87.5],
      [39, -84],
      [43, -78.7],
      [45, -76],
    ],
    width: 4.8,
  },
  {
    points: [
      [-45, -39],
      [-47.7, -33],
      [-51, -26],
      [-55, -18],
      [-58.5, -11],
      [-60, -8],
    ],
    width: 3.2,
  },
  {
    points: [
      [45, -39],
      [47.7, -33],
      [51, -26],
      [55, -18],
      [58.5, -11],
      [60, -8],
    ],
    width: 3.2,
  },
  {
    points: [
      [-50.5, 15.2],
      [-47, 14.8],
      [-44, 14.5],
      [-41.5, 14.8],
      [-39.5, 15.3],
      [-38, 15.7],
      [-36.5, 16.2],
      [-34.5, 16.7],
      [-32.5, 17.3],
    ],
    width: 2.6,
  },
  {
    points: [
      [-51, 19],
      [-47.5, 18.7],
      [-44, 18.5],
      [-41.5, 19.1],
      [-38.5, 19.8],
      [-35.5, 19.9],
      [-33, 19.5],
    ],
    width: 1.8,
  },
  {
    points: [
      [-51, 22.2],
      [-48, 21.8],
      [-45, 21.5],
      [-42, 21.1],
      [-39, 20.5],
      [-37, 20.1],
    ],
    width: 1.6,
  },
  {
    points: [
      [-26, 19],
      [-23.5, 20],
      [-20.5, 21.5],
      [-18.5, 23.3],
    ],
    width: 1.8,
  },
  {
    points: [
      [50.5, 15.2],
      [47, 14.8],
      [44, 14.5],
      [41.5, 14.8],
      [39.5, 15.3],
      [38, 15.7],
      [36.5, 16.2],
      [34.5, 16.7],
      [32.5, 17.3],
    ],
    width: 2.6,
  },
  {
    points: [
      [51, 19],
      [47.5, 18.7],
      [44, 18.5],
      [41.5, 19.1],
      [38.5, 19.8],
      [35.5, 19.9],
      [33, 19.5],
    ],
    width: 1.8,
  },
  {
    points: [
      [51, 22.2],
      [48, 21.8],
      [45, 21.5],
      [42, 21.1],
      [39, 20.5],
      [37, 20.1],
    ],
    width: 1.6,
  },
  {
    points: [
      [26, 19],
      [23.5, 20],
      [20.5, 21.5],
      [18.5, 23.3],
    ],
    width: 1.8,
  },
  {
    points: [
      [-50, 24.5],
      [-47, 25],
      [-44, 25.2],
      [-41, 25],
      [-38.5, 24.2],
      [-36.5, 22.6],
      [-35.5, 21.2],
    ],
    width: 1.8,
  },
  {
    points: [
      [-46, 11.5],
      [-45.2, 13],
      [-44.6, 14.2],
    ],
    width: 1.5,
  },
  {
    points: [
      [-49, 28.5],
      [-45, 27.6],
      [-41.5, 26.4],
      [-39, 25.2],
    ],
    width: 1.6,
  },
  {
    points: [
      [-42, 27.6],
      [-41.4, 26.4],
      [-41, 25.2],
    ],
    width: 1.3,
  },
  {
    points: [
      [50, 24.5],
      [47, 25],
      [44, 25.2],
      [41, 25],
      [38.5, 24.2],
      [36.5, 22.6],
      [35.5, 21.2],
    ],
    width: 1.8,
  },
  {
    points: [
      [46, 11.5],
      [45.2, 13],
      [44.6, 14.2],
    ],
    width: 1.5,
  },
  {
    points: [
      [49, 28.5],
      [45, 27.6],
      [41.5, 26.4],
      [39, 25.2],
    ],
    width: 1.6,
  },
  {
    points: [
      [42, 27.6],
      [41.4, 26.4],
      [41, 25.2],
    ],
    width: 1.3,
  },
  {
    points: [
      [-12, 15.4],
      [-7, 15.9],
      [-3, 16.1],
      [0, 15.8],
      [3, 16.1],
      [7, 15.9],
      [12, 15.4],
    ],
    width: 2,
  },
];

export const radiusAt = (blob: Blob, theta: number): number =>
  1 +
  blob.amps.reduce(
    (sum, amp, i) =>
      sum + amp * Math.cos((i + 2) * theta + (blob.phases[i] ?? 0)),
    0,
  );

const outline = (blob: Blob, count: number): Point[] =>
  Array.from({ length: count }, (_, i): Point => {
    const theta = (2 * Math.PI * i) / count;
    const r = radiusAt(blob, theta);
    return [
      blob.cx + blob.rx * r * Math.cos(theta),
      0,
      blob.cz + blob.rz * r * Math.sin(theta),
    ];
  });

export const insideBlob = (
  blob: Blob,
  x: number,
  z: number,
  margin: number,
): boolean => {
  const dx = (x - blob.cx) / blob.rx;
  const dz = (z - blob.cz) / blob.rz;
  return (
    Math.hypot(dx, dz) <
    radiusAt(blob, Math.atan2(dz, dx)) + margin / Math.min(blob.rx, blob.rz)
  );
};

const spline = (points: Stream["points"], perSegment: number): Point[] => {
  const at = (i: number): readonly [number, number] =>
    points[Math.max(0, Math.min(points.length - 1, i))] ?? [0, 0];
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++)
    for (let s = 0; s < perSegment; s++) {
      const t = s / perSegment;
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const c = (k: 0 | 1): number =>
        0.5 *
        (2 * p1[k] +
          (-p0[k] + p2[k]) * t +
          (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t +
          (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t ** 3);
      out.push([c(0), 0, c(1)]);
    }
  const last = at(points.length - 1);
  out.push([last[0], 0, last[1]]);
  return out;
};

export const STREAM_PATHS = STREAMS.map((s) => {
  const dry = s.points.filter(
    ([x, z]) => hillHeight(x, z) < RIVER_MOUNTAIN_CUT,
  );
  return { path: dry.length >= 2 ? spline(dry, 4) : [], width: s.width };
});

const segmentDistance = (x: number, z: number, a: Point, b: Point): number => {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const length = dx * dx + dz * dz;
  const t =
    length === 0
      ? 0
      : Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / length));
  return Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz);
};

export const waterSignedDistance = (x: number, z: number): number => {
  let best = Infinity;
  for (const pond of PONDS) {
    const dx = (x - pond.cx) / pond.rx;
    const dz = (z - pond.cz) / pond.rz;
    best = Math.min(
      best,
      (Math.hypot(dx, dz) - radiusAt(pond, Math.atan2(dz, dx))) *
        Math.min(pond.rx, pond.rz),
    );
  }
  for (const { path, width } of STREAM_PATHS)
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      if (a !== undefined && b !== undefined)
        best = Math.min(best, segmentDistance(x, z, a, b) - width / 2);
    }
  return best;
};

export const nearWater = (x: number, z: number, margin: number): boolean =>
  PONDS.some((pond) => insideBlob(pond, x, z, margin)) ||
  STREAM_PATHS.some(({ path, width }) =>
    path.some(([px, , pz]) => Math.hypot(px - x, pz - z) < width / 2 + margin),
  );

const UP: Point = [0, 1, 0];

export const appendWaterSurfaces = ({ sink }: Builder): void => {
  for (const pond of PONDS) {
    const ring = outline(pond, 28);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      appendTriangleFacing(
        sink,
        WATER_ID,
        [pond.cx, WATER_LEVEL, pond.cz],
        [a[0], WATER_LEVEL, a[2]],
        [b[0], WATER_LEVEL, b[2]],
        UP,
      );
    });
  }
  for (const { path, width } of STREAM_PATHS) {
    const edges = path.map((p, i) => {
      const prev = path[Math.max(0, i - 1)] ?? p;
      const next = path[Math.min(path.length - 1, i + 1)] ?? p;
      const dx = next[0] - prev[0];
      const dz = next[2] - prev[2];
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * (width / 2);
      const nz = (dx / len) * (width / 2);
      const left: Point = [p[0] + nx, WATER_LEVEL, p[2] + nz];
      const right: Point = [p[0] - nx, WATER_LEVEL, p[2] - nz];
      return { left, right };
    });
    for (let i = 0; i + 1 < edges.length; i++) {
      const a = edges[i];
      const b = edges[i + 1];
      if (a !== undefined && b !== undefined)
        appendQuadFacing(sink, WATER_ID, a.left, a.right, b.right, b.left, UP);
    }
  }
};

const rock = (
  { sink }: Builder,
  x: number,
  z: number,
  radius: number,
): void => {
  appendShadedMesh(
    sink,
    materialId("rock"),
    icosphere(vec3(0, 0, 0), radius, 0, MATERIALS.rock, true),
    [x, radius * 0.45, z],
  );
};

export const appendWaterBanks = (builder: Builder): void => {
  const { sink, random } = builder;
  for (const pond of PONDS) {
    const ring = outline(pond, 40);
    const stride = PONDS.indexOf(pond) < GARDEN_PONDS ? 2 : 4;
    ring.forEach((p, i) => {
      if (i % stride !== 0) return;
      const dx = p[0] - pond.cx;
      const dz = p[2] - pond.cz;
      const len = Math.hypot(dx, dz) || 1;
      const x = p[0] + (dx / len) * 0.2 + jitter(random, 0.15);
      const z = p[2] + (dz / len) * 0.2 + jitter(random, 0.15);
      if (
        STREAM_PATHS.some(({ path, width }) =>
          path.some(
            ([px, , pz]) => Math.hypot(px - x, pz - z) < width / 2 + 0.4,
          ),
        )
      )
        return;
      rock(builder, x, z, 0.22 + random() * 0.25);
    });
  }
  for (const { path, width } of STREAM_PATHS)
    path.forEach((p, i) => {
      if (i % 2 === 1 || i === 0 || i === path.length - 1) return;
      const q = path[i + 1] ?? p;
      const dx = q[0] - p[0];
      const dz = q[2] - p[2];
      const len = Math.hypot(dx, dz) || 1;
      for (const side of [-1, 1]) {
        const x =
          p[0] + (-dz / len) * (width / 2 + 0.1) * side + jitter(random, 0.1);
        const z =
          p[2] + (dx / len) * (width / 2 + 0.1) * side + jitter(random, 0.1);
        if (PONDS.some((pond) => insideBlob(pond, x, z, 0.3))) continue;
        rock(builder, x, z, 0.14 + random() * 0.14);
      }
    });
  for (const island of ISLANDS) {
    const ring = outline(island, 20);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      appendTriangleFacing(
        sink,
        materialId("gravel"),
        [island.cx, ISLAND_LEVEL, island.cz],
        [a[0], ISLAND_LEVEL, a[2]],
        [b[0], ISLAND_LEVEL, b[2]],
        UP,
      );
      if (i % 2 === 0) rock(builder, a[0], a[2], 0.25 + random() * 0.2);
    });
  }
  for (let cluster = 0; cluster < 14; cluster++) {
    const pond = PONDS[cluster % PONDS.length];
    if (pond === undefined) continue;
    const theta = random() * 6.28;
    const r = radiusAt(pond, theta);
    const cx = pond.cx + pond.rx * r * Math.cos(theta) * 0.97;
    const cz = pond.cz + pond.rz * r * Math.sin(theta) * 0.97;
    for (let i = 0; i < 7; i++)
      appendFrustum(sink, materialId("reed"), {
        cx: cx + jitter(random, 0.4),
        cz: cz + jitter(random, 0.4),
        y0: 0,
        y1: 1 + random() * 0.8,
        r0: 0.03,
        r1: 0.005,
        sides: 3,
      });
  }
};
