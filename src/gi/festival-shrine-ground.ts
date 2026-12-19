import { materialId, MATERIALS } from "@/gi/festival-shrine-materials";
import {
  connectorPoints,
  FAR_END,
  FAR_LANES,
  LANE_GAP,
  laneCurve,
  STALLS,
} from "@/gi/festival-shrine-props";
import type { Builder, Point } from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  jitter,
} from "@/gi/festival-shrine-shapes";
import { STREAM_GAP } from "@/gi/festival-shrine-structures";
import { appendRibbon, curveOffset } from "@/gi/festival-shrine-terrain";
import { nearWater } from "@/gi/festival-shrine-water";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

const LANE_SAMPLE = 2.5;
const LANE_WIDTH = 1.9;

type Rect = readonly [number, number, number, number];

const KEEP_CLEAR: readonly Rect[] = [
  [-5.6, 5.6, -49, 32],
  [-20.5, -7.5, -36.5, -23.5],
  [-30, 30, -75, -37],
];

const clearOf = (x: number, z: number): boolean =>
  !KEEP_CLEAR.some(
    ([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1,
  ) && !STALLS.some((stall) => Math.hypot(x - stall.cx, z - stall.cz) < 2.6);

export const appendGravelAndKerbs = ({ sink, random }: Builder): void => {
  for (const side of [-1, 1]) {
    const x0 = side * 3.1;
    const x1 = side * 5.4;
    appendQuadFacing(
      sink,
      materialId("gravel"),
      [Math.min(x0, x1), 0.012, -48],
      [Math.min(x0, x1), 0.012, 30],
      [Math.max(x0, x1), 0.012, 30],
      [Math.max(x0, x1), 0.012, -48],
      [0, 1, 0],
    );
    for (const [za, zb] of [
      [-48, STREAM_GAP[0]],
      [STREAM_GAP[1], 30],
    ] as const)
      appendBox(
        sink,
        materialId("paving"),
        [Math.min(x0, x1) - 0.08, 0, za],
        [Math.min(x0, x1) + 0.08, 0.11, zb],
        false,
      );
  }
  const pebble = icosphere(vec3(0, 0, 0), 1, 0, MATERIALS.gravel, true);
  for (let i = 0; i < 90; i++) {
    const side = random() < 0.5 ? -1 : 1;
    const x = side * (3.3 + random() * 2);
    const z = -35 + random() * 56;
    if (nearWater(x, z, 0.5)) continue;
    const r = 0.05 + random() * 0.09;
    appendShadedMesh(sink, materialId("gravel"), scaled(pebble, r), [
      x,
      r * 0.4,
      z,
    ]);
  }
};

const scaled = (
  mesh: ReturnType<typeof icosphere>,
  factor: number,
): ReturnType<typeof icosphere> => ({
  ...mesh,
  positions: mesh.positions.map((v) => v * factor),
});

export const appendLanes = ({ sink }: Builder): void => {
  for (const [x0, x1, z0, z1] of [
    [-37, -10.5, -1.7, 1.7],
    [10.5, 37, 12.3, 15.7],
    [-37, -10.5, 6.3, 9.7],
    [10.5, 37, 20.3, 23.7],
  ] as const)
    appendQuadFacing(
      sink,
      materialId("gravel"),
      [x0, 0.012, z0],
      [x0, 0.012, z1],
      [x1, 0.012, z1],
      [x1, 0.012, z0],
      [0, 1, 0],
    );
};

export const appendGrass = ({ sink, random }: Builder): void => {
  let placed = 0;
  for (let attempt = 0; attempt < 5000 && placed < 200; attempt++) {
    const x = -48 + random() * 96;
    const z = -52 + random() * 80;
    if (!clearOf(x, z)) continue;
    placed++;
    for (let blade = 0; blade < 3; blade++)
      appendFrustum(sink, materialId("grass"), {
        cx: x + jitter(random, 0.08),
        cz: z + jitter(random, 0.08),
        y0: 0,
        y1: 0.22 + random() * 0.3,
        r0: 0.035,
        r1: 0.004,
        sides: 3,
        rotation: random() * 3,
      });
  }
};

export const appendPetals = ({ sink, random }: Builder): void => {
  for (let i = 0; i < 400; i++) {
    const onPaving = random() < 0.55;
    const x = onPaving ? jitter(random, 3) : jitter(random, 30);
    const z = onPaving ? -34 + random() * 54 : -45 + random() * 65;
    if (!onPaving && !clearOf(x, z)) continue;
    const y = onPaving ? 0.075 : 0.02;
    const a = random() * Math.PI;
    const dx = 0.05 * Math.cos(a);
    const dz = 0.05 * Math.sin(a);
    const corners: [Point, Point, Point, Point] = [
      [x - dx, y, z - dz],
      [x - dz, y, z + dx],
      [x + dx, y, z + dz],
      [x + dz, y, z - dx],
    ];
    appendQuadFacing(sink, materialId("petal"), ...corners, [0, 1, 0]);
  }
};

export const appendMaple = (
  { sink, random }: Builder,
  x: number,
  z: number,
): void => {
  const height = 2.6 + random() * 1;
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: 0,
    y1: height,
    r0: 0.3,
    r1: 0.16,
    sides: 7,
    smooth: true,
  });
  for (let i = 0; i < 4; i++) {
    const r = 1.1 + random() * 0.6;
    const a = random() * 6.28;
    const spread = i === 0 ? 0 : 0.9 + random() * 0.5;
    appendShadedMesh(
      sink,
      materialId("maple"),
      icosphere(vec3(0, 0, 0), r, 1, MATERIALS.maple, true),
      [
        x + spread * Math.cos(a),
        height + 0.3 + random() * 0.7,
        z + spread * Math.sin(a),
      ],
    );
  }
};

export const MAPLES: readonly (readonly [number, number])[] = [
  [15, -40],
  [-23, -40],
  [-17, 10],
];

export const appendBambooClump = (
  { sink, random }: Builder,
  cx: number,
  cz: number,
): void => {
  for (let i = 0; i < 12; i++) {
    const x = cx + jitter(random, 1.4);
    const z = cz + jitter(random, 1.4);
    const h = 7 + random() * 5;
    appendFrustum(sink, materialId("bambooCane"), {
      cx: x,
      cz: z,
      y0: 0,
      y1: h,
      r0: 0.08,
      r1: 0.05,
      sides: 5,
      smooth: true,
    });
    for (let node = 1; node < 5; node++)
      appendFrustum(sink, materialId("bambooCane"), {
        cx: x,
        cz: z,
        y0: (h * node) / 5,
        y1: (h * node) / 5 + 0.05,
        r0: 0.1,
        r1: 0.1,
        sides: 5,
      });
  }
};

export const BAMBOO: readonly (readonly [number, number])[] = [
  [-36, -8],
  [30.5, -34],
  [-30, 4],
];

export const appendHills = ({ sink, random }: Builder): void => {
  for (let i = 0; i < 9; i++) {
    const x = -150 + i * 38 + jitter(random, 8);
    const z = -140 - random() * 25;
    appendFrustum(sink, materialId("hill"), {
      cx: x,
      cz: z,
      y0: -2,
      y1: 18 + random() * 28,
      r0: 55 + random() * 25,
      r1: 6 + random() * 10,
      sides: 16,
      smooth: true,
      topCap: true,
    });
  }
};

export const appendFarLanes = (builder: Builder): void => {
  for (const side of [-1, 1] as const)
    appendRibbon(builder, connectorPoints(side), LANE_WIDTH);
  FAR_LANES.forEach(({ x, from }, laneIndex) => {
    for (const side of [-1, 1] as const) {
      const curve = laneCurve(laneIndex, side);
      const points: (readonly [number, number])[] = [];
      for (let z = from; z > FAR_END; z -= LANE_SAMPLE)
        points.push([side * (x + LANE_GAP / 2) + curveOffset(curve, z), z]);
      appendRibbon(builder, points, LANE_WIDTH);
    }
  });
};
