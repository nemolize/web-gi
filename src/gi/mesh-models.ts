import { buildSceneMeshInWorker } from "@/gi/mesh-build";
import type { MeshModelManifest } from "@/gi/mesh-loader";
import { makeCornellKnotMesh, makeMeshLampsMesh } from "@/gi/mesh-shapes";
import type { MeshSceneVariant, Scene } from "@/gi/scene";
import {
  buildCornellKnotScene,
  buildMengerSpongeScene,
  buildMeshLampsScene,
  buildSunsetDunesScene,
  CORNELL_KNOT_PEDESTAL_TOP,
  makeMengerSpongeMesh,
} from "@/gi/scene";
import { makeSunsetDunesMesh } from "@/gi/sunset-dunes";

type DownloadableMeshScene = Exclude<
  MeshSceneVariant,
  "cornellKnot" | "mengerSponge" | "meshLamps" | "sunsetDunes"
>;
type MeshSceneSource =
  | { readonly build: (signal: AbortSignal) => Promise<Scene> }
  | { readonly manifest: MeshModelManifest };

export const MESH_SCENE_CREDITS: Partial<Record<MeshSceneVariant, string>> = {
  bistro:
    "Amazon Lumberyard Bistro, by Amazon Lumberyard via the McGuire Computer Graphics Archive, CC BY 4.0. Simplified: fewer triangles, flat shading, base colour and transparency textures at reduced resolution.",
  sponza:
    "Crytek Sponza, © 2010 Frank Meinl, Crytek, based on Marko Dabrovic’s original, via the McGuire Computer Graphics Archive (CC BY 3.0). Reoriented and rescaled with flat shading, approximate colours and no textures.",
  whiteRoom:
    "The White Room by Jay-Artist, via Benedikt Bitterli’s Rendering Resources (CC BY 3.0, creativecommons.org/licenses/by/3.0/). Simplified geometry, flat diffuse colours and sun and sky lighting.",
};

const manifests = new Map<DownloadableMeshScene, MeshModelManifest>([
  [
    "bistro",
    {
      name: "Bistro",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/bistro-30a0c796.wgmb",
      bytes: 38776176,
      sha256:
        "30a0c796ded725205c00f0a0436afdf419e887a5fafc85b2f355f7982193600f",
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

const meshLampsSource: MeshSceneSource = {
  build: async (signal) =>
    buildMeshLampsScene(
      await buildSceneMeshInWorker(makeMeshLampsMesh(), signal),
    ),
};

const sunsetDunesSource: MeshSceneSource = {
  build: async (signal) =>
    buildSunsetDunesScene(
      await buildSceneMeshInWorker(makeSunsetDunesMesh(), signal),
    ),
};

export const meshSceneSource = (
  variant: MeshSceneVariant,
): MeshSceneSource | undefined => {
  if (variant === "cornellKnot") return cornellKnotSource;
  if (variant === "mengerSponge") return mengerSpongeSource;
  if (variant === "meshLamps") return meshLampsSource;
  if (variant === "sunsetDunes") return sunsetDunesSource;
  const manifest = manifests.get(variant);
  return manifest === undefined ? undefined : { manifest };
};

export const registerMeshManifest = (
  variant: DownloadableMeshScene,
  manifest: MeshModelManifest,
): void => {
  manifests.set(variant, manifest);
};
