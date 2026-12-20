import { appendHipRoof } from "@/gi/festival-shrine-extras";
import { materialId, MATERIALS } from "@/gi/festival-shrine-materials";
import type { Builder, Point } from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
} from "@/gi/festival-shrine-shapes";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

export const SANMON_Z = -39;
export const COURT = { x: 26, front: SANMON_Z, rear: -73 } as const;

const pillar = (
  { sink }: Builder,
  x: number,
  z: number,
  y0: number,
  y1: number,
  r = 0.3,
): void => {
  appendFrustum(sink, materialId("vermilion"), {
    cx: x,
    cz: z,
    y0,
    y1,
    r0: r,
    r1: r * 0.9,
    sides: 8,
    smooth: true,
  });
};

export const appendSanmon = (builder: Builder): void => {
  const { sink } = builder;
  const stone = materialId("paving");
  const plaster = materialId("plaster");
  const red = materialId("vermilion");
  const z = SANMON_Z;
  appendBox(sink, stone, [-9, 0, z - 2.6], [9, 0.8, z + 2.6], false);
  for (const side of [-1, 1])
    for (let step = 0; step < 3; step++)
      appendBox(
        sink,
        stone,
        [-2.6, 0, side === 1 ? z + 2.6 : z - 2.6 - 0.5 * (3 - step)],
        [
          2.6,
          0.2 * (step + 1),
          side === 1 ? z + 2.6 + 0.5 * (3 - step) : z - 2.6,
        ],
        false,
      );
  for (const x of [-7.2, -3.8, 3.8, 7.2])
    for (const dz of [-1.9, 1.9]) pillar(builder, x, z + dz, 0.8, 5, 0.38);
  for (const side of [-1, 1]) {
    appendBox(
      sink,
      plaster,
      [side * 4.2 - 1.6, 0.8, z - 1.2],
      [side * 4.2 + 1.6, 4.2, z + 1.2],
    );
    appendBox(
      sink,
      red,
      [side * 4.2 - 1.6, 4.2, z - 2.2],
      [side * 4.2 + 1.6, 4.55, z + 2.2],
      false,
    );
  }
  appendBox(sink, red, [-7.8, 4.6, z - 2.2], [7.8, 5, z + 2.2], false);
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [-10.5, 10.5],
    [z - 3.6, z + 3.6],
    5,
    1.9,
    5.5,
  );
  appendBox(
    sink,
    materialId("darkWood"),
    [-7.2, 6.9, z - 2.6],
    [7.2, 7.05, z + 2.6],
    false,
  );
  appendBox(sink, plaster, [-6.4, 7.05, z - 1.7], [6.4, 10, z + 1.7]);
  for (const x of [-6.4, -3.2, 0, 3.2, 6.4]) {
    appendBox(
      sink,
      red,
      [x - 0.18, 7.05, z + 1.7],
      [x + 0.18, 10, z + 1.95],
      false,
    );
    appendBox(
      sink,
      red,
      [x - 0.18, 7.05, z - 1.95],
      [x + 0.18, 10, z - 1.7],
      false,
    );
  }
  for (let i = 0; i <= 24; i++) {
    const x = -7 + (14 * i) / 24;
    appendBox(
      sink,
      red,
      [x - 0.03, 7.05, z + 2.55],
      [x + 0.03, 7.8, z + 2.61],
      false,
    );
  }
  appendBox(sink, red, [-7.1, 7.75, z + 2.5], [7.1, 7.85, z + 2.66], false);
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [-9.6, 9.6],
    [z - 3, z + 3],
    10,
    3.4,
    4.6,
  );
  for (const side of [-1, 1])
    appendFrustum(sink, materialId("bronze"), {
      cx: side * 4.9,
      cz: z,
      y0: 13.4,
      y1: 14.6,
      r0: 0.35,
      r1: 0.04,
      sides: 6,
      smooth: true,
    });
  appendFrustum(sink, materialId("clothRed"), {
    cx: 0,
    cz: z,
    y0: 2.6,
    y1: 3.8,
    r0: 0.55,
    r1: 0.55,
    sides: 10,
    smooth: true,
    topCap: true,
    bottomCap: true,
  });
  appendBox(
    sink,
    materialId("lanternFrame"),
    [-0.07, 3.8, z - 0.07],
    [0.07, 4.5, z + 0.07],
    false,
  );
};

const appendCorridor = (
  builder: Builder,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  wallOnHighSide: boolean,
): void => {
  const { sink } = builder;
  const alongX = x1 - x0 > z1 - z0;
  const length = alongX ? x1 - x0 : z1 - z0;
  const count = Math.max(1, Math.round(length / 3));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const px = alongX ? x0 + (x1 - x0) * t : x1 - 0.2;
    const pz = alongX ? z1 - 0.2 : z0 + (z1 - z0) * t;
    pillar(builder, px, pz, 0, 3.6, 0.2);
    if (i < count) {
      const lx = alongX ? px + (x1 - x0) / count / 2 : px;
      const lz = alongX ? pz : pz + (z1 - z0) / count / 2;
      appendFrustum(sink, materialId("paperDim"), {
        cx: lx,
        cz: lz,
        y0: 2.6,
        y1: 3.05,
        r0: 0.17,
        r1: 0.19,
        sides: 6,
        smooth: true,
      });
    }
  }
  appendBox(
    sink,
    materialId("plaster"),
    alongX
      ? [x0, 0, wallOnHighSide ? z1 - 0.3 : z0]
      : [wallOnHighSide ? x1 - 0.3 : x0, 0, z0],
    alongX
      ? [x1, 3.6, wallOnHighSide ? z1 : z0 + 0.3]
      : [wallOnHighSide ? x1 : x0 + 0.3, 3.6, z1],
  );
  appendBox(
    sink,
    materialId("vermilion"),
    alongX ? [x0, 3.4, z0 - 0.05] : [x0 - 0.05, 3.4, z0],
    alongX ? [x1, 3.65, z1] : [x1, 3.65, z1],
    false,
  );
  appendHipRoof(
    builder,
    materialId("roofTileB"),
    [x0 - 0.5, x1 + 0.5],
    [z0 - 0.5, z1 + 0.5],
    3.65,
    1.3,
    alongX ? 0.8 : 0.3,
  );
};

export const appendCloister = (builder: Builder): void => {
  const { x, front, rear } = COURT;
  appendCorridor(builder, -x, -10.5, front - 4, front, true);
  appendCorridor(builder, 10.5, x, front - 4, front, true);
  appendCorridor(builder, -x, -x + 4, rear, front - 4, false);
  appendCorridor(builder, x - 4, x, rear, front - 4, true);
  appendCorridor(builder, -x, x, rear, rear + 4, false);
};

const HONDEN_Z = -64;

export const appendHonden = (builder: Builder): void => {
  const { sink } = builder;
  const stone = materialId("paving");
  appendBox(
    sink,
    stone,
    [-5.5, 0, HONDEN_Z - 4.5],
    [5.5, 1.3, HONDEN_Z + 4.5],
    false,
  );
  for (let i = 0; i < 4; i++)
    appendBox(
      sink,
      stone,
      [-1.6, 0, HONDEN_Z + 4.5 + (3 - i) * 0.4],
      [1.6, 0.3 * (i + 1), HONDEN_Z + 4.5 + (4 - i) * 0.4],
      false,
    );
  appendBox(
    sink,
    materialId("plaster"),
    [-3.6, 1.3, HONDEN_Z - 2.8],
    [3.6, 4.8, HONDEN_Z + 2.8],
  );
  for (const x of [-3.6, -1.2, 1.2, 3.6])
    pillar(builder, x, HONDEN_Z + 3.2, 1.3, 4.8, 0.22);
  appendBox(
    sink,
    materialId("bronze"),
    [-0.9, 1.3, HONDEN_Z + 2.8],
    [0.9, 3.4, HONDEN_Z + 2.9],
    false,
  );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [-6.4, 6.4],
    [HONDEN_Z - 4.2, HONDEN_Z + 4.8],
    4.8,
    3.4,
    2.8,
  );
  for (let i = 0; i < 5; i++)
    appendBox(
      sink,
      materialId("bronze"),
      [-2.6 + i - 0.12, 8.2, HONDEN_Z - 0.12],
      [-2.6 + i + 0.12, 8.7, HONDEN_Z + 0.12],
      false,
    );
  for (const side of [-1, 1]) {
    appendBox(
      sink,
      materialId("bronze"),
      [side * 3 - 0.06, 8.2, HONDEN_Z - 0.8],
      [side * 3 + 0.06, 9.4, HONDEN_Z + 0.8],
      false,
    );
  }
};

export const appendKaguraden = (
  builder: Builder,
  cx: number,
  cz: number,
): void => {
  const { sink } = builder;
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 4, 0, cz - 4],
    [cx + 4, 1, cz + 4],
    false,
  );
  for (let i = 0; i < 16; i++)
    appendBox(
      sink,
      materialId("goodsPale"),
      [cx - 3.9 + i * 0.49, 1, cz - 3.9],
      [cx - 3.5 + i * 0.49, 1.03, cz + 3.9],
      false,
    );
  for (const x of [-3.6, 0, 3.6])
    for (const z of [-3.6, 0, 3.6])
      if (x !== 0 || z !== 0) pillar(builder, cx + x, cz + z, 1, 4.6, 0.22);
  appendBox(
    sink,
    materialId("vermilion"),
    [cx - 3.9, 4.6, cz - 3.9],
    [cx + 3.9, 4.95, cz + 3.9],
    false,
  );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [cx - 5.6, cx + 5.6],
    [cz - 5.6, cz + 5.6],
    4.95,
    2.3,
    2.6,
  );
  for (let i = 0; i <= 10; i++) {
    const t = -3.9 + (7.8 * i) / 10;
    appendBox(
      sink,
      materialId("vermilion"),
      [cx + t - 0.04, 1, cz + 3.88],
      [cx + t + 0.04, 1.8, cz + 3.96],
      false,
    );
  }
  appendBox(
    sink,
    materialId("vermilion"),
    [cx - 3.9, 1.75, cz + 3.86],
    [cx + 3.9, 1.85, cz + 3.98],
    false,
  );
};

export const appendTemizuya = (
  builder: Builder,
  cx: number,
  cz: number,
): void => {
  const { sink } = builder;
  appendBox(
    sink,
    materialId("paving"),
    [cx - 2.4, 0, cz - 1.8],
    [cx + 2.4, 0.2, cz + 1.8],
    false,
  );
  for (const x of [-2, 2])
    for (const z of [-1.4, 1.4])
      pillar(builder, cx + x, cz + z, 0.2, 3.2, 0.14);
  const stone = materialId("paving");
  appendBox(
    sink,
    stone,
    [cx - 1.5, 0.2, cz - 0.7],
    [cx + 1.5, 0.8, cz + 0.7],
    false,
  );
  appendBox(
    sink,
    stone,
    [cx - 1.5, 0.8, cz - 0.7],
    [cx + 1.5, 0.98, cz - 0.52],
    false,
  );
  appendBox(
    sink,
    stone,
    [cx - 1.5, 0.8, cz + 0.52],
    [cx + 1.5, 0.98, cz + 0.7],
    false,
  );
  appendBox(
    sink,
    stone,
    [cx - 1.5, 0.8, cz - 0.52],
    [cx - 1.32, 0.98, cz + 0.52],
    false,
  );
  appendBox(
    sink,
    stone,
    [cx + 1.32, 0.8, cz - 0.52],
    [cx + 1.5, 0.98, cz + 0.52],
    false,
  );
  appendQuadFacing(
    sink,
    materialId("water"),
    [cx - 1.32, 0.9, cz - 0.52],
    [cx - 1.32, 0.9, cz + 0.52],
    [cx + 1.32, 0.9, cz + 0.52],
    [cx + 1.32, 0.9, cz - 0.52],
    [0, 1, 0],
  );
  for (const x of [-0.8, 0, 0.8])
    appendBox(
      sink,
      materialId("darkWood"),
      [cx + x - 0.04, 0.99, cz - 0.4],
      [cx + x + 0.04, 1.03, cz + 0.2],
      false,
    );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [cx - 3, cx + 3],
    [cz - 2.4, cz + 2.4],
    3.2,
    1.4,
    1.6,
  );
};

export const appendKomaKame = (
  builder: Builder,
  x: number,
  z: number,
  facing: 1 | -1,
): void => {
  const { sink } = builder;
  const stone = materialId("paving");
  const top = 1.2;
  appendBox(sink, stone, [x - 0.9, 0, z - 1], [x + 0.9, 0.35, z + 1]);
  appendBox(sink, stone, [x - 0.75, 0.35, z - 0.85], [x + 0.75, top, z + 0.85]);
  appendBox(
    sink,
    stone,
    [x - 0.85, top, z - 0.95],
    [x + 0.85, top + 0.1, z + 0.95],
  );
  const tiers = [
    { y0: top + 0.1, y1: top + 0.4, r0: 0.78, r1: 0.7 },
    { y0: top + 0.4, y1: top + 0.62, r0: 0.7, r1: 0.5 },
    { y0: top + 0.62, y1: top + 0.74, r0: 0.5, r1: 0.28 },
  ];
  for (const tier of tiers)
    appendFrustum(sink, materialId("rock"), {
      cx: x,
      cz: z,
      ...tier,
      sides: 8,
      smooth: true,
      topCap: tier === tiers[2],
    });
  appendFrustum(sink, stone, {
    cx: x,
    cz: z,
    y0: top + 0.1,
    y1: top + 0.18,
    r0: 0.86,
    r1: 0.86,
    sides: 8,
  });
  const headZ = z + facing * 0.95;
  appendShadedMesh(
    sink,
    materialId("rock"),
    icosphere(vec3(0, 0, 0), 0.24, 1, MATERIALS.rock, true),
    [x, top + 0.42, headZ],
  );
  appendBox(
    sink,
    stone,
    [x - 0.1, top + 0.12, z + facing * 0.7 - 0.14],
    [x + 0.1, top + 0.36, z + facing * 0.7 + 0.14],
    false,
  );
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      appendBox(
        sink,
        stone,
        [x + sx * 0.7 - 0.12, top + 0.1, z + sz * 0.55 - 0.16],
        [x + sx * 0.7 + 0.12, top + 0.3, z + sz * 0.55 + 0.16],
        false,
      );
  appendBox(
    sink,
    stone,
    [x - 0.05, top + 0.1, z - facing * 0.95],
    [x + 0.05, top + 0.2, z - facing * 0.75],
    false,
  );
};

export const appendShinboku = (
  builder: Builder,
  cx: number,
  cz: number,
): void => {
  const { sink, random } = builder;
  appendFrustum(sink, materialId("trunk"), {
    cx,
    cz,
    y0: 0,
    y1: 9,
    r0: 1.5,
    r1: 0.9,
    sides: 10,
    smooth: true,
  });
  for (let i = 0; i < 7; i++) {
    const a = (2 * Math.PI * i) / 7 + random();
    const spread = i === 0 ? 0 : 2 + random() * 2;
    const r = 3 + random() * 1.5;
    appendShadedMesh(
      sink,
      materialId("cedar"),
      icosphere(vec3(0, 0, 0), r, 2, MATERIALS.cedar, true),
      [
        cx + spread * Math.cos(a),
        9.5 + random() * 2,
        cz + spread * Math.sin(a),
      ],
    );
  }
  const rope = materialId("straw");
  const segments = 14;
  for (let i = 0; i < segments; i++) {
    const a = (2 * Math.PI * i) / segments;
    const b = (2 * Math.PI * (i + 1)) / segments;
    const r = 1.4;
    const p = (t: number): Point => [
      cx + r * Math.cos(t),
      2.2,
      cz + r * Math.sin(t),
    ];
    const [ax, , az] = p(a);
    const [bx, , bz] = p(b);
    appendBox(
      sink,
      rope,
      [Math.min(ax, bx) - 0.07, 2.1, Math.min(az, bz) - 0.07],
      [Math.max(ax, bx) + 0.07, 2.3, Math.max(az, bz) + 0.07],
      false,
    );
    if (i % 2 === 0)
      appendQuadFacing(
        sink,
        materialId("plaster"),
        [ax - 0.1, 2.1, az],
        [ax + 0.1, 2.1, az],
        [ax + 0.1, 1.6, az],
        [ax - 0.1, 1.6, az],
        [Math.cos(a), 0, Math.sin(a)],
      );
  }
};

export const COURT_FLOOR = [
  [-COURT.x + 4, COURT.x - 4],
  [COURT.rear + 4, COURT.front - 4],
] as const;

export const appendCourtFloor = ({ sink }: Builder): void => {
  const [[x0, x1], [z0, z1]] = COURT_FLOOR;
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
