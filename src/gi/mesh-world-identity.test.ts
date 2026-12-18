import { describe, expect, it } from "vitest";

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

const digest = async (scene: Scene): Promise<string> => {
  const parts: Uint8Array[] = [];
  const packed = packSceneBuffers(scene);
  for (const buffer of [
    packed.small,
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

/** Recorded with the clusters split (#651), which MeshWorld must not move: the scenes that build without a download. */
const BEFORE: Record<string, string> = {
  classic: "fa89d6903fadbc177c51502c79556bf76ac8695dbe62540c63c0d4aff6fd7356",
  glassShapes:
    "1419a9029910db6a323773e97711da931580469adbf8974ce30360513f54c502",
  manyLights:
    "6a9209b0cde60d0d67d428dd0636b093ca78d0054293ea4622893a53fa8bcaa5",
  doorway: "7a30d54810d62ce90511868b028cdb9c3b44cbca3857962cf16d9b2dd697d764",
  cove: "eecdbda98598cd622823afd8270cb27ec11ef9fb294f76b07bd3227ec7fbc83f",
  pillars: "e6546695b5b495bbae658f6dc83fc8f72744eab2cf7497f581a429c270cb5261",
  windowRoom:
    "ac56ed59142f128f08633fcdd3a668fa336551d4a0bc7ea525d353e49a2c14f3",
  outdoor: "5ec74f79dee65e1eff80390467c61ca424ef8bd919ca385d825a2f45029fbbec",
  sphereField:
    "916a7ac3c6b2577ceaf2a36e6ef04a2faa4bf0c4a017b6dd4e831bf36c959544",
  whiteFurnace:
    "199884d68eb81ad1b6886d9303e0e9bbcd542581ecedcbbdc775e969cfb9df48",
  cornellKnot:
    "f16c087487ef0571e00970899c0692221ed506ada6d8e4300414cf18cd8d1b9b",
  mengerSponge:
    "95b83f2be2e4967e868bbaba9ed10841f7b15ae727003f48cb0e80dcdc9b4fe9",
  sunsetDunes:
    "f4d03f90c5ae1cbda03b07e59c96ef30246c0383fc7c15de879d3eaca09a0fef",
  generatedTerrain:
    "ae6ebe95a397976458dd47b9e4cf3b89a3ca26b906d75285595afb96bddc56a0",
  rooftopCity:
    "29b049be4b6c533d2e7dee0cf0b605273b52ae43986af14eaa75cea7fede4c9b",
  streetLowOccluders:
    "36093531853f0c9fd0795dd1d78669079072c4bd577b22fda054a2b1647fe0f8",
  instancingVending:
    "bdf3bfda5d2bd2b651d223558745fd4c3c731f0e9e4fccf2b6488e75bb7a4e8d",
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
};

describe("GPU buffers of a scene with a mesh world", () => {
  it.each(Object.entries(BEFORE))(
    "%s packs byte-identically to the recorded buffers",
    async (name, expected) => {
      const make = SCENES[name];
      if (make === undefined) throw new Error(`No builder for ${name}`);
      expect(await digest(make())).toBe(expected);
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
