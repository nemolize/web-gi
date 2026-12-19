import {
  materialId,
  type MaterialName,
  MATERIALS,
} from "@/gi/festival-shrine-materials";
import type { Point, ShapeSink } from "@/gi/festival-shrine-shapes";
import {
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  jitter,
} from "@/gi/festival-shrine-shapes";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

export type StallKind =
  | "goldfish"
  | "cottonCandy"
  | "candyApple"
  | "masks"
  | "shooting"
  | "takoyaki"
  | "yakisoba"
  | "balloons";

export const STALL_KINDS: readonly StallKind[] = [
  "goldfish",
  "cottonCandy",
  "candyApple",
  "masks",
  "shooting",
  "takoyaki",
  "yakisoba",
  "balloons",
];

export type StallContext = {
  readonly sink: ShapeSink;
  readonly random: () => number;
  readonly at: (lx: number, y: number, lz: number) => Point;
  readonly box: (material: MaterialName, lo: Point, hi: Point) => void;
  readonly front: 1 | -1;
};

const ball = (
  { sink, at }: StallContext,
  material: MaterialName,
  radius: number,
  [lx, y, lz]: Point,
  subdivisions = 0,
): void => {
  appendShadedMesh(
    sink,
    materialId(material),
    icosphere(vec3(0, 0, 0), radius, subdivisions, MATERIALS[material], true),
    at(lx, y, lz),
  );
};

const stick = (
  { sink, at }: StallContext,
  material: MaterialName,
  lx: number,
  lz: number,
  y0: number,
  y1: number,
): void => {
  const [x, , z] = at(lx, 0, lz);
  appendFrustum(sink, materialId(material), {
    cx: x,
    cz: z,
    y0,
    y1,
    r0: 0.012,
    r1: 0.012,
    sides: 3,
  });
};

const PRIZES: readonly [MaterialName, ...MaterialName[]] = [
  "clothRed",
  "indigo",
  "goodsGold",
  "bamboo",
  "petal",
  "pastelBlue",
];

const pick = <T>(random: () => number, items: readonly [T, ...T[]]): T =>
  items[Math.floor(random() * items.length)] ?? items[0];

const GOODS: Record<StallKind, (ctx: StallContext) => void> = {
  goldfish: (ctx) => {
    const { box, sink, at, random } = ctx;
    box("indigo", [-1.3, 0.55, 0.15], [1.3, 0.95, 0.2]);
    box("indigo", [-1.3, 0.55, 0.75], [1.3, 0.95, 0.8]);
    box("indigo", [-1.3, 0.55, 0.15], [-1.25, 0.95, 0.8]);
    box("indigo", [1.25, 0.55, 0.15], [1.3, 0.95, 0.8]);
    appendQuadFacing(
      sink,
      materialId("water"),
      at(-1.25, 0.85, 0.2),
      at(1.25, 0.85, 0.2),
      at(1.25, 0.85, 0.75),
      at(-1.25, 0.85, 0.75),
      [0, 1, 0],
    );
    for (let i = 0; i < 14; i++)
      box(
        random() < 0.7 ? "clothRed" : "clothWhite",
        [-1.1 + random() * 2.1, 0.87, 0.28 + random() * 0.42],
        [-1.0 + random() * 2.1, 0.89, 0.31 + random() * 0.42],
      );
  },
  cottonCandy: (ctx) => {
    const { random } = ctx;
    for (let i = 0; i < 9; i++) {
      const lx = -1.2 + i * 0.3;
      stick(ctx, "goodsPale", lx, 0.45, 1, 1.45);
      ball(ctx, pick(random, ["petal", "pastelBlue", "clothWhite"]), 0.16, [
        lx,
        1.6,
        0.45,
      ]);
    }
    ctx.box("clothWhite", [-1.3, 1, 0.3], [1.3, 1.05, 0.6]);
  },
  candyApple: (ctx) => {
    ctx.box("darkWood", [-1.2, 1, 0.3], [1.2, 1.08, 0.7]);
    for (let i = 0; i < 12; i++) {
      const lx = -1.1 + i * 0.2;
      stick(ctx, "goodsPale", lx, 0.5, 1.08, 1.4);
      ball(ctx, "clothRed", 0.075, [lx, 1.45, 0.5]);
    }
  },
  masks: (ctx) => {
    const { random } = ctx;
    for (let row = 0; row < 2; row++)
      for (let i = 0; i < 7; i++) {
        const lx = -1.3 + i * 0.43;
        const y = 1.4 + row * 0.42;
        ctx.box(
          pick(random, [
            "clothRed",
            "clothWhite",
            "indigo",
            "goodsGold",
            "vermilion",
            "bamboo",
          ]),
          [lx - 0.14, y, -0.68],
          [lx + 0.14, y + 0.32, -0.64],
        );
      }
    ctx.box("goodsPale", [-1.3, 1, 0.3], [1.3, 1.1, 0.7]);
  },
  shooting: (ctx) => {
    const { random } = ctx;
    for (let tier = 0; tier < 3; tier++) {
      ctx.box(
        "darkWood",
        [-1.4, 1 + tier * 0.45, -0.65],
        [1.4, 1.04 + tier * 0.45, -0.1],
      );
      for (let i = 0; i < 6; i++) {
        const lx = -1.2 + i * 0.45 + jitter(random, 0.04);
        const h = 0.14 + random() * 0.12;
        ctx.box(
          pick(random, PRIZES),
          [lx - 0.1, 1.04 + tier * 0.45, -0.5],
          [lx + 0.1, 1.04 + tier * 0.45 + h, -0.3],
        );
      }
    }
  },
  takoyaki: (ctx) => {
    ctx.box("lanternFrame", [-1, 1, 0.2], [1, 1.2, 0.75]);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        ball(
          ctx,
          "goodsGold",
          0.06,
          [-0.75 + i * 0.5, 1.26, 0.3 + j * 0.17],
          0,
        );
    ctx.box("lanternFrame", [0.9, 1.2, 0.25], [1.05, 1.9, 0.4]);
  },
  yakisoba: (ctx) => {
    ctx.box("lanternFrame", [-1.2, 1, 0.2], [0.6, 1.15, 0.75]);
    ctx.box("goodsGold", [-1, 1.15, 0.3], [0.4, 1.3, 0.65]);
    for (let i = 0; i < 4; i++)
      ctx.box(
        "goodsPale",
        [0.75, 1 + i * 0.1, 0.3],
        [1.25, 1.09 + i * 0.1, 0.7],
      );
  },
  balloons: (ctx) => {
    const { random } = ctx;
    for (let i = 0; i < 11; i++) {
      const lx = -1.3 + i * 0.26;
      const y = 1.75 + random() * 0.35;
      stick(ctx, "goodsPale", lx, 0.5, 1.05, y);
      ball(ctx, pick(random, PRIZES), 0.17, [lx, y + 0.12, 0.5]);
    }
    ctx.box("clothRed", [-1.3, 1, 0.3], [1.3, 1.05, 0.7]);
  },
};

export const appendGoods = (kind: StallKind, ctx: StallContext): void => {
  GOODS[kind](ctx);
};
