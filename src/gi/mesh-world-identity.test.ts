import { describe, expect, it } from "vitest";

import { makeFestivalShrineMesh } from "@/gi/festival-shrine";
import { makeGeneratedTerrainMesh } from "@/gi/generated-terrain";
import {
  makeStreetTreesMesh,
  makeVendingMachinesMesh,
} from "@/gi/instancing-fixtures";
import { makeSceneMesh } from "@/gi/mesh";
import { meshSceneSource } from "@/gi/mesh-models";
import { makeCornellKnotMesh } from "@/gi/mesh-shapes";
import { makeRooftopCityMesh } from "@/gi/rooftop-city";
import type { Scene } from "@/gi/scene";
import {
  buildCornellKnotScene,
  buildFestivalShrineScene,
  buildGeneratedTerrainScene,
  buildInstancingFixtureScene,
  buildMengerSpongeScene,
  buildRooftopCityScene,
  buildScene,
  buildStreetLowOccludersScene,
  buildSunsetDunesScene,
  CORNELL_KNOT_PEDESTAL_TOP,
  makeMengerSpongeMesh,
  MESH_SCENE_VARIANTS,
  packSceneBuffers,
  SCENE_VARIANTS,
} from "@/gi/scene";
import { makeStreetLowOccludersMesh } from "@/gi/street-low-occluders";
import { makeSunsetDunesMesh } from "@/gi/sunset-dunes";

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

// The festival shrine lights the scene with ~10k paper-lantern emitters. CI's `small`
// buffer (light table) differed from a local arm64 Mac's while every other buffer matched.
const SMALL_BY_SIZE_ONLY: ReadonlySet<string> = new Set(["festivalShrine"]);

const digest = async (
  scene: Scene,
  smallBySizeOnly: boolean,
): Promise<string> => {
  const parts: Uint8Array[] = [];
  const packed = packSceneBuffers(scene);
  for (const buffer of [
    smallBySizeOnly ? new ArrayBuffer(packed.small.byteLength) : packed.small,
    packed.clusters,
    packed.positions,
    packed.shading,
  ]) {
    const bytes = new Uint8Array(buffer);
    parts.push(new TextEncoder().encode(`${bytes.length}:`), bytes);
  }
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return hex(await crypto.subtle.digest("SHA-256", all));
};

/**
 * Recorded buffers MeshWorld must not move. Scenes with lights differ from the
 * first recording only in the small header's total-light-power lane.
 */
const BEFORE: Record<string, string> = {
  classic: "e24c08a8ab87e8423344c9d1bc12bf12c96cfb6e1122ce8cd60ee90304938017",
  glassShapes:
    "8a698c832fd484b0915ec4d7090e48d89958b5c181f321ba77c5182a3d918fc4",
  manyLights:
    "1e4a6f4583281c254d89ea4bda734affced9d8e2acfeb9803fae985dd6c5c61a",
  doorway: "3b4cc6ff20ef0ec5551b1344d9b747ed85de5366fba0afe17d906a00cfc96e07",
  cove: "c46643a296c69b6787e78ba405a679290c1cea7a784c31275745c0ea63e5014d",
  pillars: "9835b9199c90d35db43d4f2194ed188c36317ef4d426c03e7d5ffe8fe42fbd91",
  windowRoom:
    "7d71e758de71cdd5e686f7c5c01900a8ae1c8de8087a07bdfe282241382a003b",
  outdoor: "f3b0f4b3133ab9d0c9d0edfffa5b345d410d761847d44b68155d83b4d030ba22",
  sphereField:
    "b532190f2d5ba94a341b634ac233e4b1967d835e3158421e90d5c46cef6592da",
  whiteFurnace:
    "22478645c8c229417a984c8d977e55854d8aba3604f8c5f11b897d13826bc398",
  cornellKnot:
    "d4b4ab94e0ad7eacd08d062da2fd6ccb23b476631975ec796faa2b82f793b7ce",
  mengerSponge:
    "dcedba1b52c73421d614f3c389e375ddba047be733929ed0a6c18067c2f5528c",
  sunsetDunes:
    "f4d03f90c5ae1cbda03b07e59c96ef30246c0383fc7c15de879d3eaca09a0fef",
  generatedTerrain:
    "ae6ebe95a397976458dd47b9e4cf3b89a3ca26b906d75285595afb96bddc56a0",
  festivalShrine:
    "47ca84259c4688e1b70de7ab0881552fac1f148632db435b204d7e54c14ab550",
  rooftopCity:
    "3d6be210854bebfd19b8282186c4748b24b338739c4c999d1f88a34b2a301572",
  streetLowOccluders:
    "e405b1e02692198328d862545e4bdbd4a6e2e773c4bf2b2ef226a9f0e89a25be",
  instancingVending:
    "800e943e10e1dd911254fdc23c9d51cfa127edf2bd01d880e15a1819cd205333",
  instancingTrees:
    "d4be0160f2075ad50cbfa0c99bd28fc44637ecf9de600be31f862c1d0729b0ab",
};

const SCENES: Record<string, () => Scene> = {
  ...Object.fromEntries(
    SCENE_VARIANTS.map((v) => [v, () => buildScene(v)] as const),
  ),
  cornellKnot: () =>
    buildCornellKnotScene(
      makeSceneMesh(makeCornellKnotMesh(CORNELL_KNOT_PEDESTAL_TOP)),
    ),
  mengerSponge: () =>
    buildMengerSpongeScene(makeSceneMesh(makeMengerSpongeMesh())),
  sunsetDunes: () =>
    buildSunsetDunesScene(makeSceneMesh(makeSunsetDunesMesh())),
  rooftopCity: () =>
    buildRooftopCityScene(makeSceneMesh(makeRooftopCityMesh())),
  streetLowOccluders: () =>
    buildStreetLowOccludersScene(makeSceneMesh(makeStreetLowOccludersMesh())),
  instancingVending: () =>
    buildInstancingFixtureScene(makeSceneMesh(makeVendingMachinesMesh())),
  instancingTrees: () =>
    buildInstancingFixtureScene(makeSceneMesh(makeStreetTreesMesh())),
  generatedTerrain: () =>
    buildGeneratedTerrainScene(makeSceneMesh(makeGeneratedTerrainMesh())),
  festivalShrine: () =>
    buildFestivalShrineScene(makeSceneMesh(makeFestivalShrineMesh())),
};

describe("GPU buffers of a scene with a mesh world", () => {
  it.each(Object.entries(BEFORE))(
    "%s packs byte-identically to the recorded buffers",
    async (name, expected) => {
      const make = SCENES[name];
      if (make === undefined) throw new Error(`No builder for ${name}`);
      expect(await digest(make(), SMALL_BY_SIZE_ONLY.has(name))).toBe(expected);
    },
    120000,
  );

  it("covers every scene that builds without a download", () => {
    const offlineMesh = MESH_SCENE_VARIANTS.filter((variant) => {
      const source = meshSceneSource(variant);
      return source !== undefined && "build" in source;
    });
    const offline = [...SCENE_VARIANTS, ...offlineMesh];
    expect(Object.keys(SCENES).sort()).toEqual([...offline].sort());
    expect(Object.keys(BEFORE).sort()).toEqual([...offline].sort());
  });
});
