import { appendKomaKame } from "@/gi/festival-shrine-compound";
import { materialId, type MaterialName } from "@/gi/festival-shrine-materials";
import { appendCrossRope } from "@/gi/festival-shrine-ornament";
import type { Builder } from "@/gi/festival-shrine-shapes";
import { appendBox, appendFrustum } from "@/gi/festival-shrine-shapes";
import { appendTorii } from "@/gi/festival-shrine-structures";

const GATE = { cx: 0, cz: 49.5, size: 1 } as const;
const ROPES_Z = [37, 46] as const;
const GUARD_X = 6;
const GUARD_Z = 47.5;
const BRAZIER_X = 5;
const BRAZIER_Z = 50.5;
const CROWD_SIZE = 34;
const CROWD_X = 2.7;
const CROWD_Z = [33, 49] as const;

const CLOTHES: readonly MaterialName[] = [
  "clothRed",
  "indigo",
  "goodsGold",
  "clothWhite",
  "bamboo",
  "blossomC",
];

const appendBrazier = ({ sink }: Builder, x: number, z: number): void => {
  appendBox(
    sink,
    materialId("lanternFrame"),
    [x - 0.1, 0, z - 0.1],
    [x + 0.1, 1.1, z + 0.1],
    false,
  );
  appendFrustum(sink, materialId("lanternFrame"), {
    cx: x,
    cz: z,
    y0: 1.1,
    y1: 1.5,
    r0: 0.3,
    r1: 0.5,
    sides: 8,
  });
  appendFrustum(sink, materialId("lanternPaperRed"), {
    cx: x,
    cz: z,
    y0: 1.5,
    y1: 2,
    r0: 0.4,
    r1: 0.08,
    sides: 6,
    smooth: true,
  });
};

const appendPerson = (
  { sink }: Builder,
  x: number,
  z: number,
  cloth: MaterialName,
): void => {
  appendFrustum(sink, materialId(cloth), {
    cx: x,
    cz: z,
    y0: 0,
    y1: 1.25,
    r0: 0.27,
    r1: 0.17,
    sides: 6,
    smooth: true,
  });
  appendFrustum(sink, materialId("goodsPale"), {
    cx: x,
    cz: z,
    y0: 1.25,
    y1: 1.55,
    r0: 0.13,
    r1: 0.11,
    sides: 6,
    smooth: true,
    topCap: true,
  });
};

export const appendEntrance = (builder: Builder): void => {
  appendTorii(builder, GATE);
  for (const z of ROPES_Z) appendCrossRope(builder, z);
  for (const side of [-1, 1] as const) {
    appendKomaKame(builder, side * GUARD_X, GUARD_Z, 1);
    appendBrazier(builder, side * BRAZIER_X, BRAZIER_Z);
  }
  const { random } = builder;
  for (let i = 0; i < CROWD_SIZE; i++) {
    const x = (random() * 2 - 1) * CROWD_X;
    const z = CROWD_Z[0] + random() * (CROWD_Z[1] - CROWD_Z[0]);
    const cloth = CLOTHES[Math.floor(random() * CLOTHES.length)] ?? "clothRed";
    appendPerson(builder, x, z, cloth);
  }
};
