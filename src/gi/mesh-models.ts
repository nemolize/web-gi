import type { MeshModelManifest } from "@/gi/mesh-loader";
import type { MeshSceneVariant } from "@/gi/scene";

export const MESH_SCENE_CREDITS: Record<MeshSceneVariant, string> = {
  bistro:
    "Amazon Lumberyard Bistro, by Amazon Lumberyard via the McGuire Computer Graphics Archive, CC BY 4.0. Simplified: fewer triangles, no textures, flat shading, approximate colours.",
};

const manifests = new Map<MeshSceneVariant, MeshModelManifest>([
  [
    "bistro",
    {
      name: "Bistro",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/bistro-ff2d9adb.wgmb",
      bytes: 16426560,
      sha256:
        "ff2d9adbdd3aa7f7560f196d64cee6a92b65a64fe993d0f0b51f670ad2b9441e",
    },
  ],
]);

export const meshManifest = (
  variant: MeshSceneVariant,
): MeshModelManifest | undefined => manifests.get(variant);

export const registerMeshManifest = (
  variant: MeshSceneVariant,
  manifest: MeshModelManifest,
): void => {
  manifests.set(variant, manifest);
};
