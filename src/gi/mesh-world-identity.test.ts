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
  packClusters,
  packGlassShapes,
  packLights,
  packQuads,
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
  for (const pack of [packQuads, packClusters, packLights, packGlassShapes]) {
    const bytes = new Uint8Array(pack(scene));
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

/** Recorded at 79df98f, before MeshWorld: the scenes that build without a download. */
const BEFORE: Record<string, string> = {
  classic: "a136e9ffe53ed67b87d4f81dcaaa95e80c56bc49d5b04568d72bd1b8c946f247",
  glassShapes:
    "ca2cde4872dba459eaff756a2e8c4ec8f2657c74b7adaf4726f722615b48757e",
  manyLights:
    "c0c4f0334aded4ca1030b0f1f55dbf0a944ca7bfdfe8d431e2a8f5f091d34e88",
  doorway: "abaf3180f981e5effa2262f389cde7ef6d385e62a39187526e895428058c595b",
  cove: "3d187b16cbda1b181fd468476a19ddca915c0aa12201b0f5ffc4443d6b915814",
  pillars: "e11219ffa6bab1fa3da80ea6a411202b9aa8a190854a18a6245b16d190ae30e2",
  windowRoom:
    "a0809968ec6ea8fbb31ed8a1b93e975323233fad53202d5b0ac9af4b1633b676",
  outdoor: "3cdbe8f07519eb6b0be9d35e3181c627b4c2a6802c6a68c93bd77765ae751db1",
  sphereField:
    "f272671148bd75348cc3895198a0289ac4a8261c0d1da952ccf615a9390d9067",
  whiteFurnace:
    "373c18de0ed1476807f56aab0b9662077065e060ef9d1fd510d213abb6e9e20e",
  cornellKnot:
    "e7d9408220893f3888676bf1d46a58baecd96b3964f32ab4dc029080cba82522",
  mengerSponge:
    "d9ef1fbe912c1322bf89ef934d68b81b902b6b9d028b8c853c64be0744710e4c",
  sunsetDunes:
    "fa485f2bf7f078fb39a5b481469ea85e5d989eca3cb104daf947588c7e734455",
  generatedTerrain:
    "9d42c7621f886c38262604c0cde4781a9fec9cd1823ffa23932778c98c946de1",
  rooftopCity:
    "6e00e4e9e91b633ee7bd90654f210ce070a2d70a6b9b355191e07beabfcfd23e",
  streetLowOccluders:
    "7173b17fc86304804ee60cad6158f52361f8a8964deea6fac9fbfdfddccae35f",
  instancingVending:
    "78e7ac410a671f641f7e56e4129adb0aa68dd8bbb6bc9bde05db62080b154280",
  instancingTrees:
    "c8e5050c48f383731e911a27eafedab9dd0a1c1b1a9af3ff2e841076091fbf80",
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
    "%s packs byte-identically to 79df98f",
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
