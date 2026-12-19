import {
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
  appendTriangleFacing,
  jitter,
  part,
} from "@/gi/festival-shrine-shapes";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

const NOBORI_Z = [3, -22, -28, -34] as const;
const NOBORI_POLE_X = 5.2;
const NOBORI_COLOURS: readonly MaterialName[] = [
  "indigo",
  "clothRed",
  "clothWhite",
];

const appendNobori = (
  { sink, random }: Builder,
  side: 1 | -1,
  z: number,
): void => {
  const x = side * NOBORI_POLE_X;
  const wood = materialId("darkWood");
  appendBox(sink, wood, [x - 0.04, 0, z - 0.04], [x + 0.04, 5.3, z + 0.04]);
  const outer = x + side * 0.95;
  appendBox(
    sink,
    wood,
    [Math.min(x, outer), 5, z - 0.025],
    [Math.max(x, outer), 5.05, z + 0.025],
  );
  const colour = materialId(
    NOBORI_COLOURS[Math.floor(random() * NOBORI_COLOURS.length)] ?? "indigo",
  );
  const segments = 4;
  for (let i = 0; i < segments; i++) {
    const x0 = x + (side * 0.95 * i) / segments;
    const x1 = x + (side * 0.95 * (i + 1)) / segments;
    const wave = (k: number): number => 0.06 * Math.sin(k * 1.7 + z);
    const corners: [Point, Point, Point, Point] = [
      [x0, 1.4, z + wave(i)],
      [x1, 1.4, z + wave(i + 1)],
      [x1, 4.95, z + wave(i + 1)],
      [x0, 4.95, z + wave(i)],
    ];
    appendQuadFacing(sink, colour, ...corners, [0, 0, 1]);
    appendQuadFacing(sink, colour, ...corners, [0, 0, -1]);
  }
};

const SHIDE_COUNT = 8;

const appendShimenawa = (
  { sink }: Builder,
  cx: number,
  cz: number,
  size: number,
): void => {
  const half = 2.3 * size;
  const top = 5.55 * size;
  const sag = (u: number): number => 0.25 * size * (1 - u * u);
  const segments = 12;
  const rope = (u: number): Point => [
    cx + half * u,
    top - sag(u),
    cz + 0.3 * size,
  ];
  for (let i = 0; i < segments; i++) {
    const [ax, ay] = rope(-1 + (2 * i) / segments);
    const [bx, by] = rope(-1 + (2 * (i + 1)) / segments);
    const r = 0.09 * size;
    appendBox(
      sink,
      materialId("straw"),
      [Math.min(ax, bx), Math.min(ay, by) - r, cz + 0.3 * size - r],
      [Math.max(ax, bx), Math.max(ay, by) + r, cz + 0.3 * size + r],
    );
  }
  for (let i = 0; i < SHIDE_COUNT; i++) {
    const u = -0.85 + (1.7 * i) / (SHIDE_COUNT - 1);
    const [x, y, z] = rope(u);
    const w = 0.12 * size;
    const h = 0.4 * size;
    const zig = 0.05 * size;
    for (const facing of [1, -1] as const) {
      appendQuadFacing(
        sink,
        materialId("plaster"),
        [x - w, y, z],
        [x + w, y, z],
        [x + w, y - h / 2, z + zig],
        [x - w, y - h / 2, z + zig],
        [0, 0, facing],
      );
      appendQuadFacing(
        sink,
        materialId("plaster"),
        [x - w, y - h / 2, z + zig],
        [x + w, y - h / 2, z + zig],
        [x + w, y - h, z],
        [x - w, y - h, z],
        [0, 0, facing],
      );
    }
  }
};

const appendStoneLantern = ({ sink }: Builder, x: number, z: number): void => {
  const stone = materialId("paving");
  appendBox(
    sink,
    stone,
    [x - 0.4, 0, z - 0.4],
    [x + 0.4, 0.15, z + 0.4],
    false,
  );
  appendFrustum(sink, stone, {
    cx: x,
    cz: z,
    y0: 0.15,
    y1: 1,
    r0: 0.22,
    r1: 0.18,
    sides: 6,
    smooth: true,
    topCap: true,
  });
  appendBox(sink, stone, [x - 0.3, 1, z - 0.3], [x + 0.3, 1.1, z + 0.3]);
  appendBox(sink, stone, [x - 0.22, 1.1, z - 0.22], [x + 0.22, 1.55, z + 0.22]);
  appendFrustum(sink, stone, {
    cx: x,
    cz: z,
    y0: 1.55,
    y1: 1.95,
    r0: 0.62,
    r1: 0.1,
    sides: 4,
    rotation: Math.PI / 4,
    bottomCap: true,
  });
  appendFrustum(sink, stone, {
    cx: x,
    cz: z,
    y0: 1.95,
    y1: 2.15,
    r0: 0.1,
    r1: 0.04,
    sides: 6,
    smooth: true,
  });
};

const STONE_LANTERNS: readonly (readonly [number, number])[] = [
  [-5.6, 1],
  [5.6, 1],
  [-5.6, -8],
  [-5.6, -20],
  [12, -19.5],
  [16, -19.5],
  [3.8, -36],
  [-3.8, -36],
  [4.2, -47],
  [-4.2, -47],
];

const appendEmaRack = (
  { sink, random }: Builder,
  x: number,
  z: number,
): void => {
  const wood = materialId("darkWood");
  for (const dz of [-1.6, 1.6])
    appendBox(
      sink,
      wood,
      [x - 0.06, 0, z + dz - 0.06],
      [x + 0.06, 2.4, z + dz + 0.06],
    );
  appendBox(sink, wood, [x - 0.05, 2.3, z - 1.65], [x + 0.05, 2.4, z + 1.65]);
  appendBox(sink, wood, [x - 0.05, 1.0, z - 1.65], [x + 0.05, 1.1, z + 1.65]);
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 9; i++) {
      const pz = z - 1.4 + i * 0.35 + jitter(random, 0.03);
      const py = 2.2 - row * 0.5 - random() * 0.06;
      appendBox(
        sink,
        materialId("goodsPale"),
        [x + 0.06, py - 0.22, pz - 0.1],
        [x + 0.08, py, pz + 0.1],
      );
    }
};

export const appendHipRoof = (
  { sink }: Builder,
  material: number,
  [x0, x1]: readonly [number, number],
  [z0, z1]: readonly [number, number],
  eave: number,
  rise: number,
  inset: number,
): void => {
  const zc = (z0 + z1) / 2;
  const top = eave + rise;
  const rx0 = x0 + inset;
  const rx1 = x1 - inset;
  appendQuadFacing(
    sink,
    material,
    [x0, eave, z1],
    [x1, eave, z1],
    [rx1, top, zc],
    [rx0, top, zc],
    [0, 1, 1],
  );
  appendQuadFacing(
    sink,
    material,
    [x1, eave, z0],
    [x0, eave, z0],
    [rx0, top, zc],
    [rx1, top, zc],
    [0, 1, -1],
  );
  appendTriangleFacing(
    sink,
    material,
    [x0, eave, z1],
    [rx0, top, zc],
    [x0, eave, z0],
    [-1, 1, 0],
  );
  appendTriangleFacing(
    sink,
    material,
    [x1, eave, z0],
    [rx1, top, zc],
    [x1, eave, z1],
    [1, 1, 0],
  );
  appendQuadFacing(
    sink,
    material,
    [x0, eave, z0],
    [x1, eave, z0],
    [x1, eave, z1],
    [x0, eave, z1],
    [0, -1, 0],
  );
  appendBox(sink, material, [rx0, top, zc - 0.25], [rx1, top + 0.3, zc + 0.25]);
};

export const HAIDEN = { cx: 0, cz: -52 } as const;

const appendHaiden = (builder: Builder): void => {
  const { sink } = builder;
  const { cx, cz } = HAIDEN;
  const stone = materialId("paving");
  const red = materialId("vermilion");
  const wood = materialId("darkWood");
  appendBox(sink, stone, [cx - 7, 0, cz - 5], [cx + 7, 0.9, cz + 5], false);
  for (let i = 0; i < 3; i++)
    appendBox(
      sink,
      stone,
      [cx - 2 - i * 0.2, 0, cz + 5 + (2 - i) * 0.5],
      [cx + 2 + i * 0.2, 0.3 * (i + 1), cz + 5 + (3 - i) * 0.5],
      false,
    );
  appendBox(
    sink,
    materialId("plaster"),
    [cx - 5.5, 0.9, cz - 3.5],
    [cx + 5.5, 4.4, cz + 3],
  );
  appendBox(sink, wood, [cx - 5.8, 0.9, cz + 3], [cx + 5.8, 1.1, cz + 4.2]);
  for (let i = 0; i < 7; i++) {
    const x = cx - 5.4 + i * 1.8;
    appendFrustum(sink, red, {
      cx: x,
      cz: cz + 3.9,
      y0: 1.1,
      y1: 4.4,
      r0: 0.24,
      r1: 0.22,
      sides: 8,
      smooth: true,
    });
  }
  appendBox(sink, red, [cx - 5.7, 4.4, cz + 3.7], [cx + 5.7, 4.7, cz + 4.1]);
  appendBox(sink, wood, [cx - 1.4, 1.1, cz + 2.9], [cx + 1.4, 1.7, cz + 3.5]);
  appendFrustum(sink, materialId("bronze"), {
    cx,
    cz: cz + 3.9,
    y0: 3.4,
    y1: 3.8,
    r0: 0.28,
    r1: 0.18,
    sides: 8,
    smooth: true,
    topCap: true,
  });
  appendBox(
    sink,
    materialId("straw"),
    [cx - 0.08, 1.8, cz + 3.8],
    [cx + 0.08, 3.4, cz + 3.95],
  );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [cx - 8, cx + 8],
    [cz - 4.5, cz + 5.8],
    4.7,
    3.1,
    4,
  );
  for (const side of [-1, 1])
    appendBox(
      sink,
      red,
      [cx + side * 5 - 0.3, 0.9, cz + 5],
      [cx + side * 5 + 0.3, 1.5, cz + 5.6],
    );
};

const appendTamagaki = (
  { sink }: Builder,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
): void => {
  const red = materialId("vermilion");
  const run = (ax: number, az: number, bx: number, bz: number): void => {
    const length = Math.hypot(bx - ax, bz - az);
    const count = Math.max(1, Math.round(length / 1.2));
    for (let i = 0; i <= count; i++) {
      const px = ax + ((bx - ax) * i) / count;
      const pz = az + ((bz - az) * i) / count;
      appendBox(
        sink,
        red,
        [px - 0.06, y, pz - 0.06],
        [px + 0.06, y + 1.2, pz + 0.06],
        false,
      );
    }
    for (const h of [0.5, 1.05])
      appendBox(
        sink,
        red,
        [Math.min(ax, bx) - 0.04, y + h, Math.min(az, bz) - 0.04],
        [Math.max(ax, bx) + 0.04, y + h + 0.07, Math.max(az, bz) + 0.04],
        false,
      );
  };
  run(x0, z1, x1, z1);
  run(x0, z0, x0, z1);
  run(x1, z0, x1, z1);
};

const appendCedar = ({ sink, random }: Builder, x: number, z: number): void => {
  const height = 14 + random() * 8;
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: 0,
    y1: 3,
    r0: 0.4,
    r1: 0.3,
    sides: 6,
    smooth: true,
  });
  appendFrustum(sink, materialId("cedar"), {
    cx: x,
    cz: z,
    y0: 2,
    y1: height,
    r0: 1.9 + random() * 0.5,
    r1: 0.04,
    sides: 8,
    smooth: true,
  });
};

const CEDAR_ROWS: readonly (readonly [number, number])[] = [
  ...Array.from({ length: 23 }, (_, i): readonly [number, number] => [
    -48 + i * 4.3,
    -80,
  ]),
  ...Array.from({ length: 22 }, (_, i): readonly [number, number] => [
    -46 + i * 4.3,
    -87,
  ]),
  ...Array.from({ length: 8 }, (_, i): readonly [number, number] => [
    -33,
    -10 - i * 9,
  ]),
  ...Array.from({ length: 8 }, (_, i): readonly [number, number] => [
    34,
    -8 - i * 9,
  ]),
];

const appendPondScenery = ({ sink, random }: Builder): void => {
  const pond = { x0: 6, x1: 18, z0: -16, z1: -1 };
  for (let i = 0; i < 11; i++) {
    const nearX = random() < 0.5;
    const x = nearX ? pond.x0 + random() * 12 : pond.x1 + 0.7 + random() * 1.2;
    const z = nearX ? pond.z0 - 0.6 - random() * 1.2 : pond.z0 + random() * 15;
    const radius = 0.3 + random() * 0.35;
    appendShadedMesh(
      sink,
      materialId("rock"),
      icosphere(vec3(0, 0, 0), radius, 1, MATERIALS.rock, true),
      [x, radius * 0.5, z],
    );
  }
  for (let cluster = 0; cluster < 6; cluster++) {
    const cx = 17.6 + random() * 1.6;
    const cz = -15 + cluster * 2.4 + random();
    for (let i = 0; i < 8; i++)
      appendFrustum(sink, materialId("reed"), {
        cx: cx + jitter(random, 0.5),
        cz: cz + jitter(random, 0.5),
        y0: 0,
        y1: 1 + random() * 0.8,
        r0: 0.03,
        r1: 0.005,
        sides: 3,
      });
  }
};

export type ExtraParts = {
  readonly haiden: TriangleRange;
  readonly decorations: readonly TriangleRange[];
};

export const appendExtras = (
  builder: Builder,
  gates: readonly {
    readonly cx: number;
    readonly cz: number;
    readonly size: number;
  }[],
): ExtraParts => {
  const haiden = part(builder, () => {
    appendHaiden(builder);
  });
  const decorations: TriangleRange[] = [];
  const add = (build: () => void): void => {
    decorations.push(part(builder, build));
  };
  for (const { cx, cz, size } of gates)
    add(() => {
      appendShimenawa(builder, cx, cz, size);
    });
  for (const z of NOBORI_Z)
    for (const side of [-1, 1] as const)
      add(() => {
        appendNobori(builder, side, z);
      });
  for (const [x, z] of STONE_LANTERNS)
    add(() => {
      appendStoneLantern(builder, x, z);
    });
  add(() => {
    appendEmaRack(builder, -6.4, -3.5);
  });
  add(() => {
    appendTamagaki(builder, -20, -8, -36, -24, 0.8);
  });
  add(() => {
    appendTamagaki(builder, -7.5, 7.5, HAIDEN.cz - 5, HAIDEN.cz + 5, 0.9);
  });
  add(() => {
    appendPondScenery(builder);
  });
  for (const [x, z] of CEDAR_ROWS)
    add(() => {
      appendCedar(builder, x, z);
    });
  return { haiden, decorations };
};
