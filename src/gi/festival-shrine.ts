import { appendBridgesAndIslands } from "@/gi/festival-shrine-bridges";
import {
  appendCloister,
  appendCourtFloor,
  appendHonden,
  appendKaguraden,
  appendKomaKame,
  appendSanmon,
  appendShinboku,
  appendTemizuya,
  SANMON_Z,
} from "@/gi/festival-shrine-compound";
import { appendEntrance } from "@/gi/festival-shrine-entrance";
import {
  appendEstateBuildings,
  appendPadPaths,
  appendRoadExtension,
  appendRoadPoles,
  appendWilds,
} from "@/gi/festival-shrine-estate";
import { appendExtras } from "@/gi/festival-shrine-extras";
import { appendPondGarden } from "@/gi/festival-shrine-garden";
import {
  appendBambooClump,
  appendGrass,
  appendGravelAndKerbs,
  appendHills,
  appendMaple,
  appendPetals,
  BAMBOO,
  MAPLES,
} from "@/gi/festival-shrine-ground";
import { hillHeight } from "@/gi/festival-shrine-hills";
import { MAP_X, MAP_Z_NORTH, MAP_Z_SOUTH } from "@/gi/festival-shrine-map";
import {
  MATERIAL_NAMES,
  materialId,
  MATERIALS,
} from "@/gi/festival-shrine-materials";
import { appendWaterMills } from "@/gi/festival-shrine-mill";
import {
  appendCrossLanterns,
  appendHaidenOrnament,
  appendPagodaOrnament,
  appendStringLanterns,
} from "@/gi/festival-shrine-ornament";
import {
  appendLanternPole,
  appendLanternRange,
  appendStall,
  appendTree,
  type Hung,
  STALLS,
  TREES,
} from "@/gi/festival-shrine-props";
import { appendAvenue, appendAvenueBridges } from "@/gi/festival-shrine-roads";
import type {
  Builder,
  Point,
  TriangleRange,
} from "@/gi/festival-shrine-shapes";
import {
  appendQuadFacing,
  createSink,
  finishMesh,
  part,
} from "@/gi/festival-shrine-shapes";
import {
  appendApproach,
  appendPagoda,
  appendTorii,
  TORII,
  toriiLanterns,
} from "@/gi/festival-shrine-structures";
import { appendTerrain, terrainHeight } from "@/gi/festival-shrine-terrain";
import { buildPlantAtlas, plantTexture } from "@/gi/festival-shrine-texture";
import {
  appendWaterBanks,
  appendWaterSurfaces,
  nearWater,
} from "@/gi/festival-shrine-water";
import type { SceneScale } from "@/gi/medium";
import type { TriangleMesh } from "@/gi/mesh";
import { makeRandom } from "@/gi/rooftop-layout";
import { TOKYO } from "@/gi/sky-model";

export {
  LANTERN_FRAME_ID,
  LANTERN_PAPER_ID,
  LANTERN_RED_ID,
  PAVING_ID,
  WATER_ID,
} from "@/gi/festival-shrine-materials";
export type { TriangleRange } from "@/gi/festival-shrine-shapes";

export const FESTIVAL_SHRINE_TIME = {
  ...TOKYO,
  sunDayOfYear: 100,
  sunHour: 18.5,
} as const;

export const FESTIVAL_SHRINE_SCALE: SceneScale = {
  metresPerUnit: 10,
  referenceHeight: 0,
};

export const FESTIVAL_SHRINE_SEED = 610;

const UNITS_PER_METRE = 1 / FESTIVAL_SHRINE_SCALE.metresPerUnit;

export type FestivalParts = {
  readonly approach: TriangleRange;
  readonly torii: readonly TriangleRange[];
  readonly pagoda: TriangleRange;
  readonly pagodaRoofs: readonly TriangleRange[];
  readonly lanterns: readonly TriangleRange[];
  readonly stalls: readonly TriangleRange[];
  readonly trees: readonly TriangleRange[];
  readonly pond: TriangleRange;
  readonly haiden: TriangleRange;
  readonly decorations: readonly TriangleRange[];
};

const MAP_SIDE_DEPTH = 8;
const BROOK_LIFT = 0.18;
const RIVER_LIFT = 0.4;

const riverSurface = (x: number, z: number): number => {
  const mountain = hillHeight(x, z);
  if (mountain > 0.3) return mountain + RIVER_LIFT;
  const ground = terrainHeight(x, z);
  return ground > 0.05 ? ground + BROOK_LIFT : 0;
};

const POLE_ROWS_Z = [7, 0, -12, -18, -30] as const;
const POLE_X = 3.7;
const BANK_POLES: readonly (readonly [number, number, 1 | -1])[] = [
  [-2.7, -12.4, 1],
  [2.7, -12.4, -1],
  [-2.7, -17.6, 1],
  [2.7, -17.6, -1],
  [8.8, -2, 1],
  [12, 0.8, -1],
  [20, 0.8, -1],
  [25.6, -6, -1],
  [24.2, -13.6, -1],
  [11, -14.4, 1],
  [-19, -9, 1],
  [-24, -8.8, 1],
  [-31, -9.6, 1],
  [-33.4, -16, 1],
  [-22, -19.6, 1],
  [14.6, -35.2, 1],
  [18, -36.6, 1],
  [26.6, -35.4, -1],
  [28.8, -27, -1],
  [24.6, -23.4, -1],
  [-34.4, -30, 1],
  [-29, -34.6, 1],
  [-24, -30.6, 1],
];
const PAGODA_POLES = [-11.5, -16.5] as const;
const PAGODA_POLE_Z = -22.5;

export const makeFestivalShrine = (
  seed: number = FESTIVAL_SHRINE_SEED,
): { readonly mesh: TriangleMesh; readonly parts: FestivalParts } => {
  const builder: Builder = { sink: createSink(), random: makeRandom(seed) };
  const { sink } = builder;

  appendQuadFacing(
    sink,
    materialId("ground"),
    [-MAP_X, 0, MAP_Z_NORTH],
    [-MAP_X, 0, MAP_Z_SOUTH],
    [MAP_X, 0, MAP_Z_SOUTH],
    [MAP_X, 0, MAP_Z_NORTH],
    [0, 1, 0],
  );
  const walls: readonly (readonly [Point, Point, Point])[] = [
    [
      [-MAP_X, 0, MAP_Z_SOUTH],
      [MAP_X, 0, MAP_Z_SOUTH],
      [0, 0, 1],
    ],
    [
      [MAP_X, 0, MAP_Z_SOUTH],
      [MAP_X, 0, MAP_Z_NORTH],
      [1, 0, 0],
    ],
    [
      [MAP_X, 0, MAP_Z_NORTH],
      [-MAP_X, 0, MAP_Z_NORTH],
      [0, 0, -1],
    ],
    [
      [-MAP_X, 0, MAP_Z_NORTH],
      [-MAP_X, 0, MAP_Z_SOUTH],
      [-1, 0, 0],
    ],
  ];
  for (const [from, to, outward] of walls)
    appendQuadFacing(
      sink,
      materialId("rock"),
      from,
      [from[0], -MAP_SIDE_DEPTH, from[2]],
      [to[0], -MAP_SIDE_DEPTH, to[2]],
      to,
      outward,
    );
  const approach = part(builder, () => {
    appendApproach(builder);
  });
  const torii = TORII.map((gate) =>
    part(builder, () => {
      appendTorii(builder, gate);
    }),
  );
  let pagodaRoofs: TriangleRange[] = [];
  const pagoda = part(builder, () => {
    pagodaRoofs = appendPagoda(builder);
  });
  const pond = part(builder, () => {
    appendWaterSurfaces(builder, riverSurface);
  });

  const stalls: TriangleRange[] = [];
  const stallLanterns: Hung[] = [];
  for (const site of STALLS)
    stalls.push(
      part(builder, () => {
        stallLanterns.push(...appendStall(builder, site));
      }),
    );
  const trees = TREES.map((site, index) =>
    part(builder, () => {
      appendTree(builder, site, index < 3);
    }),
  );

  const extras = appendExtras(
    { sink, random: makeRandom(seed ^ 0xe7a5) },
    TORII,
  );

  const detail: Builder = { sink, random: makeRandom(seed ^ 0xd37a11) };
  appendGravelAndKerbs(detail);
  appendGrass(detail);
  appendPetals(detail);
  for (const [x, z] of MAPLES) appendMaple(detail, x, z);
  for (const [x, z] of BAMBOO) appendBambooClump(detail, x, z);
  appendHills(detail);
  appendPagodaOrnament(detail);
  appendHaidenOrnament(detail);
  appendSanmon(detail);
  appendCloister(detail);
  appendCourtFloor(detail);
  appendHonden(detail);
  appendKaguraden(detail, -14, -52);
  appendTemizuya(detail, 14, -48);
  appendTemizuya(detail, 6.8, -3.2);
  appendWaterBanks(detail);
  appendBridgesAndIslands(detail);
  appendPondGarden(detail);
  appendTerrain(detail);
  appendAvenue(detail);
  appendAvenueBridges(detail);
  appendWaterMills(detail);
  appendEntrance(detail);
  appendRoadExtension(detail);
  appendEstateBuildings(detail);
  appendPadPaths(detail);
  appendWilds(detail);
  appendKomaKame(detail, -4.4, -46, 1);
  appendKomaKame(detail, 4.4, -46, 1);
  appendShinboku(detail, 15, -62);
  appendStringLanterns(detail);
  appendCrossLanterns(detail);

  const lanterns: TriangleRange[] = [];
  for (const z of POLE_ROWS_Z)
    for (const side of [-1, 1] as const)
      lanterns.push(
        appendLanternPole(builder, side * POLE_X, z, side === 1 ? -1 : 1),
      );
  BANK_POLES.forEach(([x, z, arm], i) => {
    if (!nearWater(x + arm * 0.9, z, 0.2) && !nearWater(x, z, 0.4))
      lanterns.push(appendLanternPole(builder, x, z, arm, i % 2 === 0));
  });
  for (const x of PAGODA_POLES)
    lanterns.push(appendLanternPole(builder, x, PAGODA_POLE_Z, 1));
  for (const x of [-2.2, 2.2])
    for (const z of [SANMON_Z - 1.8, SANMON_Z + 1.8])
      lanterns.push(appendLanternRange(builder, { x, top: 4.6, z }));
  for (const hung of [
    ...toriiLanterns(TORII[0]),
    ...stallLanterns,
    ...appendRoadPoles(detail),
  ])
    lanterns.push(appendLanternRange(builder, hung));

  return {
    mesh: finishMesh(
      sink,
      MATERIAL_NAMES.map((name) => MATERIALS[name]),
      UNITS_PER_METRE,
      plantTexture(
        buildPlantAtlas(seed),
        sink.positions,
        sink.materialIds,
        MATERIAL_NAMES,
      ),
    ),
    parts: {
      approach,
      torii,
      pagoda,
      pagodaRoofs,
      lanterns,
      stalls,
      trees,
      pond,
      haiden: extras.haiden,
      decorations: extras.decorations,
    },
  };
};

export const makeFestivalShrineMesh = (
  seed: number = FESTIVAL_SHRINE_SEED,
): TriangleMesh => makeFestivalShrine(seed).mesh;
