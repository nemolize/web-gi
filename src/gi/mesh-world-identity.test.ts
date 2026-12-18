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
  classic: "ddd833ab9b2547dc79ea0236a9438b803835826895f06cb9032cd41e87b0d5e3",
  glassShapes:
    "38021eb34185866e38069f7c95b3d08406d20a7ff67b5bdd0396668a96ff26dd",
  manyLights:
    "8d77333786f063798282826da911b2dcfbcf64ffb196d0c2d77fcaaece69bb40",
  doorway: "78b889f3c4b28483770c4f232fc878e16408f41e538560f63af5560efb36fed7",
  cove: "52b164ccf9ee24c55d8ea2948437d7184a0fee5ff1d804830461f9be7f955c8d",
  pillars: "21a80488759f7c860ab717fb54ee89a7cd68a4361dfcbae74437bf871255de63",
  windowRoom:
    "5d38113b3f5e2d20947227928f8f7ff3ca0493137614a6a7fa0232276b988daf",
  outdoor: "4748b457e78b0fbfc0614d4d75f46d6bc64eb42116dc22beeb838cde0ac46034",
  sphereField:
    "4eb0463436547e4bea9b719c29aa59497cf2b652ae18fafecf98f9e847b87fd2",
  whiteFurnace:
    "e499eba9d697a9a28366610cc1443d16cadedca360c653497df843c1900dcc86",
  cornellKnot:
    "31cbe351bee8ca38d2717fbf554e85f6584539cc0ce313fab4786ea0c2f26b33",
  mengerSponge:
    "f239ea897938446e4eb02786e8a4e940204d3738fb50db8ab1c28cb5b1a73929",
  sunsetDunes:
    "9afea00ce3461049be038e97d81a83b494030112ed0b0c6790422717d3d66f9b",
  generatedTerrain:
    "3e8c05e12512b30d3893b2e725857155090857d1d3c0760054bb62d544fdb7e8",
  rooftopCity:
    "b2402406ff03556c7a6bf0a63d292c980f2ae3f90bb139388dcb6877e4559627",
  streetLowOccluders:
    "cb43234e5439b8eb28c5d45bcc39b9e870ab175d89b50fb9d68f640bac16c5be",
  instancingVending:
    "76cf46b45c0fb965150d7b1b459c742fe4c62ad045b5d3e66590067b17032067",
  instancingTrees:
    "18d5545e92fdcef68ea7bc9149a2e132d7eaab4645d5e78dd49c34169a6b2f86",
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
