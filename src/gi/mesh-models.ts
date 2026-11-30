import type { MeshModelManifest } from "@/gi/mesh-loader";
import type { MeshSceneVariant } from "@/gi/scene";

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
