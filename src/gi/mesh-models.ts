import type { MeshModelManifest } from "@/gi/mesh-loader";
import type { MeshSceneVariant } from "@/gi/scene";

export const MESH_SCENE_CREDITS: Record<MeshSceneVariant, string> = {
  bistro:
    "Amazon Lumberyard Bistro, by Amazon Lumberyard via the McGuire Computer Graphics Archive, CC BY 4.0. Simplified: fewer triangles, no textures, flat shading, approximate colours.",
};

/** Add Bistro's entry once its converted file is published (docs/bistro.md). */
const manifests = new Map<MeshSceneVariant, MeshModelManifest>();

export const meshManifest = (
  variant: MeshSceneVariant,
): MeshModelManifest | undefined => manifests.get(variant);

export const registerMeshManifest = (
  variant: MeshSceneVariant,
  manifest: MeshModelManifest,
): void => {
  manifests.set(variant, manifest);
};
