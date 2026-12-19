import { generateCity } from "@web-gi/city-gen";
import { describe, expect, it } from "vitest";

import { makeFestivalShrineMesh } from "@/gi/festival-shrine";
import {
  cityMeshToTriangleMesh,
  GENERATED_TERRAIN_SEED,
} from "@/gi/generated-terrain";
import type { SceneScale } from "@/gi/medium";
import { makeSceneMesh } from "@/gi/mesh";
import { meshSceneSource } from "@/gi/mesh-models";
import { makeRooftopCityMesh } from "@/gi/rooftop-city";
import type { Scene } from "@/gi/scene";
import {
  buildFestivalShrineScene,
  buildGeneratedTerrainScene,
  buildMengerSpongeScene,
  buildRooftopCityScene,
  buildScene,
  buildSunsetDunesScene,
  makeMengerSpongeMesh,
  MESH_SCENE_VARIANTS,
  SCENE_VARIANTS,
} from "@/gi/scene";
import { makeSunsetDunesMesh } from "@/gi/sunset-dunes";

const expectScale = (scale: SceneScale | undefined): void => {
  expect(scale?.metresPerUnit).toBeGreaterThan(0);
  expect(Number.isFinite(scale?.metresPerUnit)).toBe(true);
  expect(Number.isFinite(scale?.referenceHeight)).toBe(true);
};

describe("daylight scenes state their scale", () => {
  it.each(SCENE_VARIANTS)("built scene %s", (variant) => {
    const { atmosphere } = buildScene(variant).sky;
    if (atmosphere !== undefined) expectScale(atmosphere);
  });

  it("covers the daylight built scenes", () => {
    const daylight = SCENE_VARIANTS.filter(
      (variant) => buildScene(variant).sky.atmosphere !== undefined,
    );
    expect(daylight).toEqual(["windowRoom", "outdoor", "sphereField"]);
  });

  const CONVERTED: Record<string, SceneScale> = {
    tokyoStation: { metresPerUnit: 500, referenceHeight: 0.2 },
    shibuya: { metresPerUnit: 500, referenceHeight: 0.2 },
    shinjuku: { metresPerUnit: 1000, referenceHeight: 0.2 },
    london: { metresPerUnit: 500, referenceHeight: 0.2 },
    newYork: { metresPerUnit: 1000, referenceHeight: 0.2 },
    sanFrancisco: { metresPerUnit: 1000, referenceHeight: 0.2 },
    chicago: { metresPerUnit: 1000, referenceHeight: 0.2 },
    berlin: { metresPerUnit: 1000, referenceHeight: 0.2 },
    sponza: { metresPerUnit: 11, referenceHeight: 0.5 - 180 / 1100 },
  };

  it.each(
    MESH_SCENE_VARIANTS.filter((variant) => {
      const source = meshSceneSource(variant);
      return source !== undefined && "manifest" in source;
    }),
  )("downloaded mesh %s", (variant) => {
    const source = meshSceneSource(variant);
    const scale =
      source !== undefined && "scale" in source ? source.scale : undefined;
    expectScale(scale);
    const converted = CONVERTED[variant];
    if (converted !== undefined) expect(scale).toEqual(converted);
  });

  const built: readonly (readonly [string, () => Scene])[] = [
    [
      "mengerSponge",
      () => buildMengerSpongeScene(makeSceneMesh(makeMengerSpongeMesh())),
    ],
    [
      "sunsetDunes",
      () => buildSunsetDunesScene(makeSceneMesh(makeSunsetDunesMesh())),
    ],
    [
      "rooftopCity",
      () => buildRooftopCityScene(makeSceneMesh(makeRooftopCityMesh())),
    ],
    [
      "festivalShrine",
      () => buildFestivalShrineScene(makeSceneMesh(makeFestivalShrineMesh())),
    ],
    [
      "generatedTerrain",
      () =>
        buildGeneratedTerrainScene(
          makeSceneMesh(
            cityMeshToTriangleMesh(
              generateCity({ seed: GENERATED_TERRAIN_SEED }),
            ),
          ),
        ),
    ],
  ];

  it.each(built)("built mesh scene %s", (_name, build) => {
    expectScale(build().sky.atmosphere);
  });
});
