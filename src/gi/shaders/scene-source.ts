import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";

const RENAMED_TRACERS = [
  "traceScene",
  "traceScenePrimary",
  "traceOccludedClusters",
] as const;

/** Without a mesh the source is `scene.wgsl` unchanged: the BDPT spatial pass stalls when it grows. */
export const composeScene = (withMesh: boolean): string => {
  if (!withMesh) return sceneWgsl;
  let source = sceneWgsl;
  for (const name of RENAMED_TRACERS) {
    const declaration = `fn ${name}(`;
    if (source.split(declaration).length !== 2) {
      throw new Error(`scene.wgsl must declare ${name} exactly once`);
    }
    source = source.replace(declaration, `fn ${name}Analytic(`);
  }
  return `${source}\n${sceneMeshWgsl}`;
};
