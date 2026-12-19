import {
  appendCloister,
  appendCourtFloor,
  appendHonden,
  appendKaguraden,
  appendKomainu,
  appendSanmon,
  appendShinboku,
  appendTemizuya,
  SANMON_Z,
} from "@/gi/festival-shrine-compound";
import { appendExtras } from "@/gi/festival-shrine-extras";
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
import {
  MATERIAL_NAMES,
  materialId,
  MATERIALS,
} from "@/gi/festival-shrine-materials";
import {
  appendHaidenOrnament,
  appendPagodaOrnament,
  appendStringLanterns,
} from "@/gi/festival-shrine-ornament";
import {
  appendFarBankRail,
  appendLanternPole,
  appendLanternRange,
  appendStall,
  appendTree,
  type Hung,
  STALLS,
  TREES,
} from "@/gi/festival-shrine-props";
import type { Builder, TriangleRange } from "@/gi/festival-shrine-shapes";
import {
  appendQuadFacing,
  createSink,
  finishMesh,
  part,
} from "@/gi/festival-shrine-shapes";
import {
  appendApproach,
  appendPagoda,
  appendPond,
  appendPondRim,
  appendTorii,
  TORII,
  toriiLanterns,
} from "@/gi/festival-shrine-structures";
import type { SceneScale } from "@/gi/medium";
import type { TriangleMesh } from "@/gi/mesh";
import { makeRandom } from "@/gi/rooftop-layout";
import { TOKYO } from "@/gi/sky-model";

export {
  LANTERN_FRAME_ID,
  LANTERN_PAPER_ID,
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

const GROUND_EXTENT = 200;

const FAR_BANK_LANTERNS_X = [10.8, 12.9, 14.45] as const;
const FAR_BANK_Z = -17;

const POLE_ROWS_Z = [7, 0, -12, -18, -30] as const;
const POLE_X = 3.7;
const POND_POLES_Z = [-3, -9, -15] as const;
const POND_POLE_X = 5;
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
    [-GROUND_EXTENT, 0, -GROUND_EXTENT],
    [-GROUND_EXTENT, 0, GROUND_EXTENT],
    [GROUND_EXTENT, 0, GROUND_EXTENT],
    [GROUND_EXTENT, 0, -GROUND_EXTENT],
    [0, 1, 0],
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
    appendPond(builder);
  });
  appendPondRim(builder);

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
      appendTree(builder, site, index < 6);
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
  appendKomainu(detail, -4.4, -46, 1);
  appendKomainu(detail, 4.4, -46, 1);
  appendShinboku(detail, 15, -62);
  appendStringLanterns(detail);

  const lanterns: TriangleRange[] = [];
  for (const z of POLE_ROWS_Z)
    for (const side of [-1, 1] as const)
      lanterns.push(
        appendLanternPole(builder, side * POLE_X, z, side === 1 ? -1 : 1),
      );
  for (const z of POND_POLES_Z)
    lanterns.push(appendLanternPole(builder, POND_POLE_X, z, 1));
  for (const x of PAGODA_POLES)
    lanterns.push(appendLanternPole(builder, x, PAGODA_POLE_Z, 1));
  part(builder, () => {
    appendFarBankRail(builder);
  });
  for (const x of [-2.2, 2.2])
    for (const z of [SANMON_Z - 1.8, SANMON_Z + 1.8])
      lanterns.push(appendLanternRange(builder, { x, top: 4.6, z }));
  for (const x of FAR_BANK_LANTERNS_X)
    lanterns.push(appendLanternRange(builder, { x, top: 1.4, z: FAR_BANK_Z }));
  for (const hung of [...toriiLanterns(TORII[0]), ...stallLanterns])
    lanterns.push(appendLanternRange(builder, hung));

  return {
    mesh: finishMesh(
      sink,
      MATERIAL_NAMES.map((name) => MATERIALS[name]),
      UNITS_PER_METRE,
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
