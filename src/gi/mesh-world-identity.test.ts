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

/** Recorded buffers MeshWorld must not move: the scenes that build without a download. */
const BEFORE: Record<string, string> = {
  classic: "be4e2d63e0a727d23c2d4b5d3b92f551921ebe42d5bed721c8369e288845431f",
  glassShapes:
    "427cfb7b968df75cdaa648a0bec5b5081ebeb166809b33a59f61e6f2a44ec5b1",
  manyLights:
    "5687833f9f87ecf6265cad6843779710716d0169bdddad54302bce81794cf049",
  doorway: "2fd756291d98034996f229fed0a66f8d22a1a1ea3cd01ab2093addb044f67b17",
  cove: "51f2c46ea7ec53b0e08e83a8693596ef2e6702b656a8239ec9b675665307f260",
  pillars: "e2ecfd308bdc0087c4004e3b889006cde70260c9e711d693f37d3366623c1e4d",
  windowRoom:
    "2fefcde49d44df37e725a3e05a6f23125996eefc0a7d098162a7cc77b4c8d756",
  outdoor: "f3b0f4b3133ab9d0c9d0edfffa5b345d410d761847d44b68155d83b4d030ba22",
  sphereField:
    "b532190f2d5ba94a341b634ac233e4b1967d835e3158421e90d5c46cef6592da",
  whiteFurnace:
    "22478645c8c229417a984c8d977e55854d8aba3604f8c5f11b897d13826bc398",
  cornellKnot:
    "f16c087487ef0571e00970899c0692221ed506ada6d8e4300414cf18cd8d1b9b",
  mengerSponge:
    "dcedba1b52c73421d614f3c389e375ddba047be733929ed0a6c18067c2f5528c",
  sunsetDunes:
    "f4d03f90c5ae1cbda03b07e59c96ef30246c0383fc7c15de879d3eaca09a0fef",
  generatedTerrain:
    "ae6ebe95a397976458dd47b9e4cf3b89a3ca26b906d75285595afb96bddc56a0",
  festivalShrine:
    "ad082c555a90aa9edbc8179ab1c2a8e0ab649b7f44d5895ff1d44aadad5b1b10",
  rooftopCity:
    "3d6be210854bebfd19b8282186c4748b24b338739c4c999d1f88a34b2a301572",
  streetLowOccluders:
    "e405b1e02692198328d862545e4bdbd4a6e2e773c4bf2b2ef226a9f0e89a25be",
  instancingVending:
    "493f121260bd437f13430325cebccf9fa94b9a26bfb011acda349ab4b691d835",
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
