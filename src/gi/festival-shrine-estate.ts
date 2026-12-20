import { appendHipRoof } from "@/gi/festival-shrine-extras";
import { appendToro } from "@/gi/festival-shrine-garden";
import { AVENUE, MILLS } from "@/gi/festival-shrine-map";
import { materialId, type MaterialName } from "@/gi/festival-shrine-materials";
import { appendPine, appendRockGroup } from "@/gi/festival-shrine-nature";
import type { Hung } from "@/gi/festival-shrine-props";
import { STALLS } from "@/gi/festival-shrine-props";
import type { Builder } from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendQuadFacing,
} from "@/gi/festival-shrine-shapes";
import { appendTorii } from "@/gi/festival-shrine-structures";
import {
  appendBoulder,
  appendBroadleaf,
  appendConifer,
  appendRibbon,
  ESTATE_PADS,
  padPathPoints,
  PADS,
} from "@/gi/festival-shrine-terrain";
import { nearWater } from "@/gi/festival-shrine-water";

const ROAD_START = 30;
const MAP_EDGE = 52;
const ROAD_HALF_WIDTH = 3;
const POLE_SPACING = 9;
const JOINT_SPACING = 2;

export const appendRoadExtension = ({ sink }: Builder): void => {
  const bands: readonly MaterialName[] = [
    "paving",
    "pavingB",
    "pavingC",
    "pavingB",
  ];
  const width = (2 * ROAD_HALF_WIDTH) / bands.length;
  bands.forEach((material, i) => {
    const x0 = -ROAD_HALF_WIDTH + i * width;
    appendQuadFacing(
      sink,
      materialId(material),
      [x0, 0.062, ROAD_START],
      [x0, 0.062, MAP_EDGE],
      [x0 + width, 0.062, MAP_EDGE],
      [x0 + width, 0.062, ROAD_START],
      [0, 1, 0],
    );
  });
  for (let z = ROAD_START + JOINT_SPACING; z < MAP_EDGE; z += JOINT_SPACING)
    appendQuadFacing(
      sink,
      materialId("gravel"),
      [-ROAD_HALF_WIDTH, 0.065, z - 0.05],
      [-ROAD_HALF_WIDTH, 0.065, z + 0.05],
      [ROAD_HALF_WIDTH, 0.065, z + 0.05],
      [ROAD_HALF_WIDTH, 0.065, z - 0.05],
      [0, 1, 0],
    );
  for (const side of [-1, 1]) {
    const near = side * 3.1;
    const far = side * 5.4;
    appendQuadFacing(
      sink,
      materialId("gravel"),
      [Math.min(near, far), 0.012, ROAD_START],
      [Math.min(near, far), 0.012, MAP_EDGE],
      [Math.max(near, far), 0.012, MAP_EDGE],
      [Math.max(near, far), 0.012, ROAD_START],
      [0, 1, 0],
    );
    appendBox(
      sink,
      materialId("paving"),
      [near - 0.08, 0, ROAD_START],
      [near + 0.08, 0.11, MAP_EDGE],
      false,
    );
  }
};

export const appendRoadPoles = ({ sink }: Builder): Hung[] => {
  const hung: Hung[] = [];
  let index = 0;
  for (let z = ROAD_START + 7; z < MAP_EDGE; z += POLE_SPACING)
    for (const side of [-1, 1]) {
      const x = side * 3.7;
      appendBox(
        sink,
        materialId("darkWood"),
        [x - 0.07, 0, z - 0.07],
        [x + 0.07, 3.2, z + 0.07],
        false,
      );
      hung.push({
        x: x - side * 0.5,
        top: 3.15,
        z,
        red: index++ % 3 === 0,
        bare: true,
      });
    }
  return hung;
};

const post = (
  builder: Builder,
  material: MaterialName,
  x: number,
  z: number,
  y1: number,
  half: number,
): void => {
  appendBox(
    builder.sink,
    materialId(material),
    [x - half, 0.3, z - half],
    [x + half, y1, z + half],
    false,
  );
};

const appendShoro = (builder: Builder, cx: number, cz: number): void => {
  const { sink } = builder;
  appendBox(
    sink,
    materialId("paving"),
    [cx - 2.6, 0, cz - 2.6],
    [cx + 2.6, 0.5, cz + 2.6],
    false,
  );
  for (const x of [-2, 2])
    for (const z of [-2, 2])
      post(builder, "vermilion", cx + x, cz + z, 3.6, 0.18);
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 2.3, 3.5, cz - 2.3],
    [cx + 2.3, 3.75, cz + 2.3],
    false,
  );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [cx - 3.7, cx + 3.7],
    [cz - 3.7, cz + 3.7],
    3.75,
    1.9,
    1.7,
  );
  appendFrustum(sink, materialId("bronze"), {
    cx,
    cz,
    y0: 1.4,
    y1: 3.3,
    r0: 0.65,
    r1: 0.42,
    sides: 8,
    smooth: true,
    topCap: true,
  });
};

const appendEmaDo = (builder: Builder, cx: number, cz: number): void => {
  const { sink } = builder;
  for (const x of [-3.8, 3.8])
    for (const z of [-1.3, 1.3])
      post(builder, "darkWood", cx + x, cz + z, 2.7, 0.12);
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 3.8, 1.1, cz - 1.3],
    [cx + 3.8, 2.3, cz - 1.2],
    false,
  );
  for (let i = 0; i < 12; i++) {
    const x = cx - 3.4 + i * 0.62;
    appendBox(
      sink,
      materialId(i % 3 === 0 ? "clothRed" : "goodsPale"),
      [x, 1.3 + (i % 2) * 0.55, cz - 1.19],
      [x + 0.42, 1.75 + (i % 2) * 0.55, cz - 1.15],
      false,
    );
  }
  appendHipRoof(
    builder,
    materialId("roofTileB"),
    [cx - 4.7, cx + 4.7],
    [cz - 2.3, cz + 2.3],
    2.7,
    1.3,
    4,
  );
};

const appendChaya = (builder: Builder, cx: number, cz: number): void => {
  const { sink } = builder;
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 4, 0, cz - 2.6],
    [cx + 4, 0.6, cz + 2.6],
    false,
  );
  for (const x of [-3.6, 0, 3.6])
    for (const z of [-2.2, 2.2])
      post(builder, "darkWood", cx + x, cz + z, 3.1, 0.13);
  appendBox(
    sink,
    materialId("plaster"),
    [cx - 3.9, 0.6, cz - 2.3],
    [cx + 3.9, 3, cz - 2.2],
    false,
  );
  appendHipRoof(
    builder,
    materialId("straw"),
    [cx - 5.2, cx + 5.2],
    [cz - 3.7, cz + 3.7],
    3.1,
    2.2,
    3.3,
  );
  for (const x of [-2.4, 0, 2.4])
    appendBox(
      sink,
      materialId("indigo"),
      [cx + x - 0.9, 2.1, cz + 2.4],
      [cx + x + 0.9, 3, cz + 2.44],
      false,
    );
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 3.4, 0.45, cz + 2.7],
    [cx + 3.4, 0.55, cz + 3.3],
    false,
  );
  appendFrustum(sink, materialId("clothRed"), {
    cx: cx + 5.4,
    cz: cz + 2.5,
    y0: 2.3,
    y1: 2.8,
    r0: 1.5,
    r1: 0.05,
    sides: 8,
  });
  appendBox(
    sink,
    materialId("darkWood"),
    [cx + 5.37, 0, cz + 2.47],
    [cx + 5.43, 2.8, cz + 2.53],
    false,
  );
};

const appendSessha = (builder: Builder, cx: number, cz: number): void => {
  const { sink } = builder;
  appendBox(
    sink,
    materialId("paving"),
    [cx - 2, 0, cz - 1.8],
    [cx + 2, 0.5, cz + 1.8],
    false,
  );
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 1.5, 0.5, cz - 1.3],
    [cx + 1.5, 2.6, cz + 1.3],
    false,
  );
  appendBox(
    sink,
    materialId("vermilion"),
    [cx - 1.6, 2.5, cz - 1.4],
    [cx + 1.6, 2.7, cz + 1.4],
    false,
  );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [cx - 2.8, cx + 2.8],
    [cz - 2.5, cz + 2.5],
    2.7,
    1.5,
    1.2,
  );
  const toRoad = cx < 0 ? 1 : -1;
  appendTorii(builder, { cx: cx + toRoad * 7, cz, size: 0.6, alongX: true });
  for (const side of [-1, 1])
    appendToro(builder, [cx + toRoad * 4, cz + side * 2.6]);
};

type Site = {
  readonly pad: number;
  readonly build: (builder: Builder, cx: number, cz: number) => void;
};

const turned =
  (build: Site["build"], sign: 1 | -1): Site["build"] =>
  (builder, cx, cz) => {
    const { positions, normals } = builder.sink;
    const from = positions.length;
    build(builder, cx, cz);
    for (let i = from; i < positions.length; i += 3) {
      const lx = (positions[i] ?? 0) - cx;
      const lz = (positions[i + 2] ?? 0) - cz;
      positions[i] = cx + sign * lz;
      positions[i + 2] = cz - sign * lx;
      const nx = normals[i] ?? 0;
      const nz = normals[i + 2] ?? 0;
      normals[i] = sign * nz;
      normals[i + 2] = -sign * nx;
    }
  };

const SITES: readonly Site[] = [
  { pad: 0, build: turned(appendChaya, 1) },
  { pad: 1, build: appendSessha },
  { pad: 2, build: appendShoro },
  { pad: 3, build: appendEmaDo },
];

export const appendPadPaths = (builder: Builder): void => {
  for (const pad of ESTATE_PADS) appendRibbon(builder, padPathPoints(pad), 1.1);
};

export const appendEstateBuildings = (builder: Builder): void => {
  for (const { pad, build } of SITES) {
    const site = ESTATE_PADS[pad];
    if (site !== undefined) build(builder, site[0], site[1]);
  }
};

const nearPad = (x: number, z: number, margin: number): boolean =>
  PADS.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r + margin);

const nearStall = (x: number, z: number): boolean =>
  STALLS.some((stall) => Math.hypot(x - stall.cx, z - stall.cz) < 3.6);

const free = (x: number, z: number): boolean =>
  !nearWater(x, z, 3) && !nearPad(x, z, 2) && !nearStall(x, z);

const ESTATE_AREA = [-82, 82, -112, 52] as const;

const onTraffic = (x: number, z: number): boolean =>
  Math.abs(z - AVENUE.z) < AVENUE.halfWidth + 4 ||
  (z > -45 && Math.abs(x) < 7.5) ||
  MILLS.some(([mx, mz]) => Math.hypot(x - mx, z - mz) < 8);

const scatter = (
  builder: Builder,
  count: number,
  place: (x: number, z: number) => void,
  accept: (x: number, z: number) => boolean = () => true,
): void => {
  const { random } = builder;
  let placed = 0;
  for (let attempt = 0; attempt < count * 60 && placed < count; attempt++) {
    const x = ESTATE_AREA[0] + random() * (ESTATE_AREA[1] - ESTATE_AREA[0]);
    const z = ESTATE_AREA[2] + random() * (ESTATE_AREA[3] - ESTATE_AREA[2]);
    const insideShrine = Math.abs(x) < 44 && z < 40 && z > -90;
    const onRoad = z > 30 && Math.abs(x) < 8;
    if (insideShrine || onRoad || onTraffic(x, z)) continue;
    if (!free(x, z) || !accept(x, z)) continue;
    placed++;
    place(x, z);
  }
};

export const appendWilds = (builder: Builder): void => {
  const { random } = builder;
  scatter(builder, 36, (x, z) => {
    appendBoulder(builder, x, z, 1 + random() * 2.2);
  });
  scatter(builder, 55, (x, z) => {
    appendConifer(builder, x, z, 6 + random() * 6);
  });
  const leaves = ["blossom", "blossomB", "maple", "reed"] as const;
  scatter(builder, 26, (x, z) => {
    appendBroadleaf(
      builder,
      x,
      z,
      6 + random() * 3,
      leaves[Math.floor(random() * leaves.length)] ?? "blossom",
    );
  });
  const waterside = (x: number, z: number): boolean => nearWater(x, z, 9);
  scatter(
    builder,
    22,
    (x, z) => {
      appendPine(builder, x, z, 7 + random() * 4);
    },
    waterside,
  );
  scatter(
    builder,
    14,
    (x, z) => {
      appendRockGroup(builder, x, z, 0.8 + random() * 0.7);
    },
    waterside,
  );
  scatter(builder, 34, (x, z) => {
    appendBroadleaf(builder, x, z, 6.5 + random() * 3, "maple");
  });
};
