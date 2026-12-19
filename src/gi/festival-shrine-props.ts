import {
  appendGoods,
  STALL_KINDS,
  type StallKind,
} from "@/gi/festival-shrine-goods";
import {
  LANTERN_FRAME_ID,
  LANTERN_PAPER_ID,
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
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

export type Hung = {
  readonly x: number;
  readonly top: number;
  readonly z: number;
};

const appendLantern = (builder: Builder, { x, top, z }: Hung): void => {
  const { sink, random } = builder;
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
    appendLantern(builder, { x: tipX, top: POLE_HEIGHT - 0.05, z });
  });
};

export type StallSite = {
  readonly cx: number;
  readonly cz: number;
  readonly front: 1 | -1;
  readonly lit: boolean;
  readonly kind: StallKind;
  readonly awning: readonly [MaterialName, MaterialName];
};

const AWNINGS: readonly (readonly [MaterialName, MaterialName])[] = [
  ["clothRed", "clothWhite"],
  ["indigo", "clothWhite"],
  ["goodsGold", "clothWhite"],
  ["bamboo", "clothWhite"],
];

const STALL_ROWS: readonly {
  readonly cx: number;
  readonly front: 1 | -1;
  readonly zs: readonly number[];
  readonly lit: readonly number[];
}[] = [
  {
    cx: -8.5,
    front: 1,
    zs: [12, 8.4, 4.8, 1.2, -2.4, -6, -9.6, -13.2, -16.8],
    lit: [1.2, -9.6],
  },
  { cx: 8.5, front: -1, zs: [12, 8.4, 4.8], lit: [] },
  { cx: 10, front: -1, zs: [-20, -23.5, -27, -30.5, -34], lit: [-20, -27] },
];

export const STALLS: readonly StallSite[] = STALL_ROWS.flatMap(
  ({ cx, front, zs, lit }, row) =>
    zs.map((cz, i): StallSite => ({
      cx,
      cz,
      front,
      lit: lit.includes(cz),
      kind: STALL_KINDS[(i + row * 3) % STALL_KINDS.length] ?? "goldfish",
      awning: AWNINGS[(i + row) % AWNINGS.length] ??
        AWNINGS[0] ?? ["clothRed", "clothWhite"],
    })),
);

const STALL_HALF_WIDTH = 1.5;
const AWNING_STRIPS = 6;

export const appendStall = (
  { sink, random }: Builder,
  { cx, cz, front, lit, kind, awning }: StallSite,
): Hung[] => {
  const world = (lx: number, y: number, lz: number): Point => [
    cx + front * lz,
    y,
    cz + lx,
  ];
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
  const towardFront: Point = [front, 0, 0];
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
    return { x, top: 2.05, z };
  });
};

export const TREES: readonly (readonly [number, number])[] = [
  [20.5, -8],
  [21, -17],
  [-6.5, -27],
  [5, -32],
  [13, -29],
  [-19, 4],
  [24, -3],
  [27, -14],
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

export const appendFarBankRail = ({ sink }: Builder): void => {
  const wood = materialId("darkWood");
  for (const x of [10.3, 14.95])
    appendBox(sink, wood, [x - 0.06, 0, -17.06], [x + 0.06, 1.6, -16.94]);
  appendBox(sink, wood, [10.3, 1.4, -17.04], [14.95, 1.5, -16.96]);
};
