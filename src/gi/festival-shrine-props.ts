import {
  appendGoods,
  STALL_KINDS,
  type StallKind,
} from "@/gi/festival-shrine-goods";
import {
  LANTERN_FRAME_ID,
  LANTERN_PAPER_ID,
  LANTERN_RED_ID,
  materialId,
  type MaterialName,
  MATERIALS,
} from "@/gi/festival-shrine-materials";
import type {
  Builder,
  Point,
  TriangleRange,
} from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  jitter,
  part,
} from "@/gi/festival-shrine-shapes";
import { nearWater } from "@/gi/festival-shrine-water";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

export type Hung = {
  readonly x: number;
  readonly top: number;
  readonly z: number;
  readonly red?: boolean;
  readonly bare?: boolean;
};

const appendLantern = (
  builder: Builder,
  { x, top, z, red, bare }: Hung,
): void => {
  const { sink, random } = builder;
  if (bare === true) {
    appendFrustum(sink, red === true ? LANTERN_RED_ID : LANTERN_PAPER_ID, {
      cx: x,
      cz: z,
      y0: top - 0.5,
      y1: top,
      r0: red === true ? 0.2 : 0.21,
      r1: red === true ? 0.2 : 0.21,
      sides: red === true ? 6 : 4,
      rotation: Math.PI / 4,
    });
    return;
  }
  const frame = LANTERN_FRAME_ID;
  const drop = 0.25 + random() * 0.08;
  const half = 0.15;
  const paperTop = top - drop - 0.04;
  const paperBottom = paperTop - 0.5;
  appendBox(
    sink,
    frame,
    [x - 0.008, top - drop, z - 0.008],
    [x + 0.008, top, z + 0.008],
  );
  appendBox(
    sink,
    frame,
    [x - half - 0.02, paperTop, z - half - 0.02],
    [x + half + 0.02, paperTop + 0.04, z + half + 0.02],
  );
  appendBox(
    sink,
    frame,
    [x - half - 0.02, paperBottom - 0.04, z - half - 0.02],
    [x + half + 0.02, paperBottom, z + half + 0.02],
  );
  if (red === true) {
    appendFrustum(sink, LANTERN_RED_ID, {
      cx: x,
      cz: z,
      y0: paperBottom,
      y1: paperTop,
      r0: 0.17,
      r1: 0.17,
      sides: 8,
      smooth: true,
    });
    return;
  }
  appendFrustum(sink, LANTERN_PAPER_ID, {
    cx: x,
    cz: z,
    y0: paperBottom,
    y1: paperTop,
    r0: half * Math.SQRT2,
    r1: half * Math.SQRT2,
    sides: 4,
    rotation: Math.PI / 4,
  });
};

export const appendLanternRange = (
  builder: Builder,
  hung: Hung,
): TriangleRange =>
  part(builder, () => {
    appendLantern(builder, hung);
  });

const POLE_HEIGHT = 3.2;
const ARM_LENGTH = 0.8;

export const appendLanternPole = (
  builder: Builder,
  x: number,
  z: number,
  armDirection: 1 | -1,
  red = false,
): TriangleRange => {
  const { sink } = builder;
  const wood = materialId("darkWood");
  const tipX = x + armDirection * ARM_LENGTH;
  return part(builder, () => {
    appendBox(
      sink,
      wood,
      [x - 0.07, 0, z - 0.07],
      [x + 0.07, POLE_HEIGHT, z + 0.07],
    );
    appendBox(
      sink,
      wood,
      [Math.min(x, tipX), POLE_HEIGHT - 0.05, z - 0.04],
      [Math.max(x, tipX), POLE_HEIGHT, z + 0.04],
    );
    appendLantern(builder, { x: tipX, top: POLE_HEIGHT - 0.05, z, red });
  });
};

export type StallSite = {
  readonly cx: number;
  readonly cz: number;
  readonly axis: "x" | "z";
  readonly front: 1 | -1;
  readonly lit: boolean;
  readonly far: boolean;
  readonly red: boolean;
  readonly kind: StallKind;
  readonly awning: readonly [MaterialName, MaterialName];
};

const AWNINGS: readonly (readonly [MaterialName, MaterialName])[] = [
  ["clothRed", "clothWhite"],
  ["indigo", "clothWhite"],
  ["goodsGold", "clothWhite"],
  ["bamboo", "clothWhite"],
];

type StallRow = {
  readonly axis: "x" | "z";
  readonly fixed: number;
  readonly front: 1 | -1;
  readonly from: number;
  readonly to: number;
};

const STALL_STEP = 3.3;

const STALL_ROWS: readonly StallRow[] = [
  { axis: "x", fixed: -8.5, front: 1, from: 25.5, to: -10.8 },
  { axis: "x", fixed: 8.5, front: -1, from: 25.5, to: 15.6 },
  { axis: "x", fixed: 10, front: -1, from: -20, to: -34 },
  { axis: "z", fixed: 2.5, front: -1, from: -12.5, to: -34 },
  { axis: "z", fixed: -2.5, front: 1, from: -12.5, to: -34 },
  { axis: "z", fixed: 16.5, front: -1, from: 12.5, to: 34 },
  { axis: "z", fixed: 11.5, front: 1, from: 12.5, to: 34 },
  { axis: "z", fixed: 10.5, front: -1, from: -12.5, to: -34 },
  { axis: "z", fixed: 5.5, front: 1, from: -12.5, to: -34 },
  { axis: "z", fixed: 24.5, front: -1, from: 12.5, to: 34 },
  { axis: "z", fixed: 19.5, front: 1, from: 12.5, to: 34 },
];

const FAR_KEEP_CLEAR: readonly (readonly [number, number, number, number])[] = [
  [28, 44, -42, -26],
];
const FAR_STEP = 4.5;
export const FAR_LANES = [40, 54, 68] as const;
export const LANE_GAP = 5;
export const FAR_RANGE = [36, -96] as const;

const FAR_ROWS: readonly StallRow[] = FAR_LANES.flatMap((x) =>
  (
    [
      [1, -1],
      [-1, 1],
    ] as const
  ).flatMap(([side, inward]): StallRow[] => [
    {
      axis: "x",
      fixed: side * x,
      front: side,
      from: FAR_RANGE[0],
      to: FAR_RANGE[1],
    },
    {
      axis: "x",
      fixed: side * (x + LANE_GAP),
      front: inward,
      from: 36,
      to: -96,
    },
  ]),
);

const rowPositions = ({ from, to }: StallRow, step: number): number[] => {
  const direction = to < from ? -1 : 1;
  const count = Math.floor(Math.abs(to - from) / step) + 1;
  return Array.from({ length: count }, (_, i) => from + direction * i * step);
};

const FAR_CLEARANCE = 2.2;

const siteOf = (
  row: StallRow,
  rowIndex: number,
  along: number,
  i: number,
  far: boolean,
): StallSite => ({
  cx: row.axis === "x" ? row.fixed : along,
  cz: row.axis === "x" ? along : row.fixed,
  axis: row.axis,
  front: row.front,
  lit: true,
  far,
  red: (i + rowIndex) % 3 === 0,
  kind: STALL_KINDS[(i + rowIndex * 3) % STALL_KINDS.length] ?? "goldfish",
  awning: AWNINGS[(i + rowIndex) % AWNINGS.length] ??
    AWNINGS[0] ?? ["clothRed", "clothWhite"],
});

export const STALLS: readonly StallSite[] = [
  ...STALL_ROWS.flatMap((row, rowIndex) =>
    rowPositions(row, STALL_STEP).map((along, i) =>
      siteOf(row, rowIndex, along, i, false),
    ),
  ),
  ...FAR_ROWS.flatMap((row, rowIndex) =>
    rowPositions(row, FAR_STEP)
      .map((along, i) => siteOf(row, rowIndex + 11, along, i, true))
      .filter(
        ({ cx, cz }) =>
          !nearWater(cx, cz, FAR_CLEARANCE) &&
          !FAR_KEEP_CLEAR.some(
            ([x0, x1, z0, z1]) => cx > x0 && cx < x1 && cz > z0 && cz < z1,
          ),
      ),
  ),
];

const STALL_HALF_WIDTH = 1.5;
const AWNING_STRIPS = 6;

export const appendStall = (
  { sink, random }: Builder,
  { cx, cz, axis, front, lit, far, red, kind, awning }: StallSite,
): Hung[] => {
  const world = (lx: number, y: number, lz: number): Point =>
    axis === "x"
      ? [cx + front * lz, y, cz + lx]
      : [cx + lx, y, cz + front * lz];
  const box = (material: MaterialName, lo: Point, hi: Point): void => {
    const a = world(lo[0], lo[1], lo[2]);
    const b = world(hi[0], hi[1], hi[2]);
    appendBox(
      sink,
      materialId(material),
      [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
      [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
    );
  };
  const towardFront: Point = axis === "x" ? [front, 0, 0] : [0, 0, front];
  if (far) {
    const flat = (material: MaterialName, lo: Point, hi: Point): void => {
      const a = world(lo[0], lo[1], lo[2]);
      const b = world(hi[0], hi[1], hi[2]);
      appendBox(
        sink,
        materialId(material),
        [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
        [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
        false,
      );
    };
    flat("darkWood", [-STALL_HALF_WIDTH, 0, 0.1], [STALL_HALF_WIDTH, 1, 0.8]);
    appendQuadFacing(
      sink,
      materialId("indigo"),
      world(-STALL_HALF_WIDTH, 0, -0.75),
      world(STALL_HALF_WIDTH, 0, -0.75),
      world(STALL_HALF_WIDTH, 2.4, -0.75),
      world(-STALL_HALF_WIDTH, 2.4, -0.75),
      towardFront,
    );
    for (const [index, half] of [-1, 1].entries())
      appendQuadFacing(
        sink,
        materialId(awning[index] ?? awning[0]),
        world(half === -1 ? -STALL_HALF_WIDTH : 0, 2.6, -0.9),
        world(half === -1 ? 0 : STALL_HALF_WIDTH, 2.6, -0.9),
        world(half === -1 ? 0 : STALL_HALF_WIDTH, 2.1, 1),
        world(half === -1 ? -STALL_HALF_WIDTH : 0, 2.1, 1),
        [0, 1, 0],
      );
    const [lx, , lz] = world(0, 0, 0.95);
    return [{ x: lx, top: 2.1, z: lz, red, bare: true }];
  }
  box("darkWood", [-STALL_HALF_WIDTH, 0, 0.1], [STALL_HALF_WIDTH, 1, 0.8]);
  box("darkWood", [-STALL_HALF_WIDTH, 0, -0.8], [STALL_HALF_WIDTH, 2.4, -0.7]);
  for (const lx of [-1, 1])
    for (const [lz, height] of [
      [-0.75, 2.6],
      [0.85, 2.3],
    ] as const)
      box(
        "darkWood",
        [lx * 1.45 - 0.05, 0, lz - 0.05],
        [lx * 1.45 + 0.05, height, lz + 0.05],
      );
  const strip = (STALL_HALF_WIDTH * 2) / AWNING_STRIPS;
  for (let i = 0; i < AWNING_STRIPS; i++) {
    const material = materialId(i % 2 === 0 ? awning[0] : awning[1]);
    const lx0 = -STALL_HALF_WIDTH + i * strip;
    const lx1 = lx0 + strip;
    appendQuadFacing(
      sink,
      material,
      world(lx0, 2.6, -0.9),
      world(lx1, 2.6, -0.9),
      world(lx1, 2.3, 1),
      world(lx0, 2.3, 1),
      [0, 1, 0],
    );
    appendQuadFacing(
      sink,
      material,
      world(lx0, 2.3, 1),
      world(lx1, 2.3, 1),
      world(lx1, 2.05, 1),
      world(lx0, 2.05, 1),
      towardFront,
    );
  }
  appendQuadFacing(
    sink,
    materialId("clothWhite"),
    world(-STALL_HALF_WIDTH, 2.58, -0.9),
    world(STALL_HALF_WIDTH, 2.58, -0.9),
    world(STALL_HALF_WIDTH, 2.28, 1),
    world(-STALL_HALF_WIDTH, 2.28, 1),
    [0, -1, 0],
  );
  appendGoods(kind, { sink, random, at: world, box, front });
  for (const lx of [-0.9, 0, 0.9])
    box("indigo", [lx - 0.35, 1.5, 0.98], [lx + 0.35, 2.05, 1.02]);
  if (!lit) {
    for (const side of [-1, 1]) {
      const [x, , z] = world(side * 1.3, 0, 0.95);
      appendBox(
        sink,
        LANTERN_FRAME_ID,
        [x - 0.17, 1.55, z - 0.17],
        [x + 0.17, 1.59, z + 0.17],
        false,
      );
      appendFrustum(sink, materialId("paperDim"), {
        cx: x,
        cz: z,
        y0: 1.1,
        y1: 1.55,
        r0: 0.17,
        r1: 0.19,
        sides: 6,
        smooth: true,
      });
    }
    return [];
  }
  return [-1, 1].map((side) => {
    const [x, , z] = world(side * 1.3, 0, 0.95);
    return { x, top: 2.05, z, red };
  });
};

export const TREES: readonly (readonly [number, number])[] = [
  [-6.5, -27],
  [5, -32],
  [13, -29],
  [-24, -22],
  [24, -38],
  [-12, 14],
];

const BLOB_SUBDIVISIONS = 2;
const BLOBS_PER_TREE = 6;
const BLOSSOM_TINTS: readonly MaterialName[] = [
  "blossom",
  "blossomB",
  "blossomC",
];

export const appendTree = (
  { sink, random }: Builder,
  [tx, tz]: readonly [number, number],
  detailed = true,
): void => {
  const x = tx + jitter(random, 0.6);
  const z = tz + jitter(random, 0.6);
  const trunkHeight = 3 + random() * 1.2;
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: 0,
    y1: trunkHeight,
    r0: 0.4,
    r1: 0.22,
    sides: 8,
    smooth: true,
  });
  for (let blob = 0; blob < BLOBS_PER_TREE; blob++) {
    const radius = 1.3 + random() * 0.7;
    const angle = (2 * Math.PI * blob) / BLOBS_PER_TREE + random();
    const spread = blob === 0 ? 0 : 1 + random() * 0.7;
    const centre = vec3(
      x + spread * Math.cos(angle),
      trunkHeight + 0.2 + random() * 0.9,
      z + spread * Math.sin(angle),
    );
    const tint =
      BLOSSOM_TINTS[Math.floor(random() * BLOSSOM_TINTS.length)] ?? "blossom";
    appendShadedMesh(
      sink,
      materialId(tint),
      icosphere(
        vec3(0, 0, 0),
        radius,
        detailed ? BLOB_SUBDIVISIONS : 1,
        MATERIALS[tint],
        true,
      ),
      [centre.x, centre.y, centre.z],
    );
  }
};
