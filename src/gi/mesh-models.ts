import { buildSceneMeshInWorker } from "@/gi/mesh-build";
import type { MeshModelManifest } from "@/gi/mesh-loader";
import { makeCornellKnotMesh } from "@/gi/mesh-shapes";
import { makeRooftopCityMesh } from "@/gi/rooftop-city";
import type { MeshSceneVariant, Scene } from "@/gi/scene";
import {
  buildCornellKnotScene,
  buildMengerSpongeScene,
  buildRooftopCityScene,
  buildSunsetDunesScene,
  CORNELL_KNOT_PEDESTAL_TOP,
  makeMengerSpongeMesh,
} from "@/gi/scene";
import { makeSunsetDunesMesh } from "@/gi/sunset-dunes";

type DownloadableMeshScene = Exclude<
  MeshSceneVariant,
  "cornellKnot" | "mengerSponge" | "rooftopCity" | "sunsetDunes"
>;
type MeshSceneSource =
  | { readonly build: (signal: AbortSignal) => Promise<Scene> }
  | { readonly manifest: MeshModelManifest };

export const MESH_SCENE_CREDITS: Partial<Record<MeshSceneVariant, string>> = {
  bistro:
    "Amazon Lumberyard Bistro, by Amazon Lumberyard via the McGuire Computer Graphics Archive, CC BY 4.0. Simplified: fewer triangles, flat shading, base colour and transparency textures at reduced resolution.",
  sponza:
    "Crytek Sponza, © 2010 Frank Meinl, Crytek, based on Marko Dabrovic’s original, via the McGuire Computer Graphics Archive (CC BY 3.0). Reoriented and rescaled with flat shading, approximate colours and no textures.",
  tokyoStation:
    "3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism, Japan, used under its site policy (compatible with CC BY 4.0). Cropped to about 1 km around Tokyo Station, recoloured with flat colours and no textures.",
  shibuya:
    "3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism, Japan, used under its site policy (compatible with CC BY 4.0). Cropped to about 1 km around the Shibuya Scramble Crossing, recoloured with flat colours and no textures.",
  whiteRoom:
    "The White Room by Jay-Artist, via Benedikt Bitterli’s Rendering Resources (CC BY 3.0, creativecommons.org/licenses/by/3.0/). Simplified geometry, flat diffuse colours and sun and sky lighting.",
};

const manifests = new Map<DownloadableMeshScene, MeshModelManifest>([
  [
    "bistro",
    {
      name: "Bistro",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/bistro-78947f21.wgmb",
      bytes: 66325040,
      sha256:
        "78947f215284afad724ec482fd9fb244a50c9bc839aaa5ca454fa6022ce20fc1",
    },
  ],
  [
    "sponza",
    {
      name: "Sponza",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/sponza-83521077.wgmb",
      bytes: 15843024,
      sha256:
        "835210779fdc1ab1ed0f3a42f58569fceac3ea46d1cea5cb7ce52574b3cf7efe",
    },
  ],
  [
    "tokyoStation",
    {
      name: "Tokyo Station",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/tokyo-station-d19b858c.wgmb",
      bytes: 9399912,
      sha256:
        "d19b858cb6d8e69a125947ea09c4addf2d32f0d9aacbf465c03a2e20e7846ad4",
    },
  ],
  [
    "shibuya",
    {
      name: "Shibuya",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/shibuya-b3f1e3ba.wgmb",
      bytes: 21520080,
      sha256:
        "b3f1e3ba83ad21f24150c04694adf6b83d90decc22890cd8d157ef2a12a6a76f",
    },
  ],
  [
    "whiteRoom",
    {
      name: "The White Room",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/white-room-5a6889c4.wgmb",
      bytes: 18903520,
      sha256:
        "5a6889c46a4e5fff583550085a494a780913ce65f8c34f081538735691a9844d",
    },
  ],
]);

const mengerSpongeSource: MeshSceneSource = {
  build: async (signal) =>
    buildMengerSpongeScene(
      await buildSceneMeshInWorker(makeMengerSpongeMesh(), signal),
    ),
};

const cornellKnotSource: MeshSceneSource = {
  build: async (signal) =>
    buildCornellKnotScene(
      await buildSceneMeshInWorker(
        makeCornellKnotMesh(CORNELL_KNOT_PEDESTAL_TOP),
        signal,
      ),
    ),
};

const sunsetDunesSource: MeshSceneSource = {
  build: async (signal) =>
    buildSunsetDunesScene(
      await buildSceneMeshInWorker(makeSunsetDunesMesh(), signal),
    ),
};

const rooftopCitySource: MeshSceneSource = {
  build: async (signal) =>
    buildRooftopCityScene(
      await buildSceneMeshInWorker(makeRooftopCityMesh(), signal),
    ),
};

export const meshSceneSource = (
  variant: MeshSceneVariant,
): MeshSceneSource | undefined => {
  if (variant === "cornellKnot") return cornellKnotSource;
  if (variant === "mengerSponge") return mengerSpongeSource;
  if (variant === "sunsetDunes") return sunsetDunesSource;
  if (variant === "rooftopCity") return rooftopCitySource;
  const manifest = manifests.get(variant);
  return manifest === undefined ? undefined : { manifest };
};

export const registerMeshManifest = (
  variant: DownloadableMeshScene,
  manifest: MeshModelManifest,
): void => {
  manifests.set(variant, manifest);
};
