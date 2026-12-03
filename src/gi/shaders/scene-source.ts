import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";
import sceneSphereBvhWgsl from "@/gi/shaders/scene-sphere-bvh.wgsl?raw";

const MESH_WRAPPED_FUNCTIONS = [
  "traceScene",
  "traceScenePrimary",
  "traceOccludedClusters",
  "sampleLightPoint",
] as const;

const LINEAR_CLOSEST = `  for (var i = 0u; i < uni.shapeCount; i = i + 1u) {
    let t = intersectGlassShape(i, ro, rd, best.t);
    if (t > 0.0) {
      best.hit = true;
      best.t = t;
      best.materialIndex = i + 1u;
    }
  }`;

const BVH_CLOSEST = `  let shape = traceAnalyticShapes(ro, rd, invRd, best.t, false);
  if (shape.index != NO_SHAPE) {
    best.hit = true;
    best.t = shape.t;
    best.materialIndex = shape.index + 1u;
  }`;

const LINEAR_ANY = `  for (var i = 0u; i < uni.shapeCount; i = i + 1u) {
    if (intersectGlassShape(i, ro, rd, tMax) > 0.0) {
      return true;
    }
  }
  return false;`;

const BVH_ANY = `  return traceAnalyticShapes(ro, rd, invRd, tMax, true).index != NO_SHAPE;`;

const withSphereTraversal = (): string => {
  if (
    sceneWgsl.split(LINEAR_CLOSEST).length !== 3 ||
    sceneWgsl.split(LINEAR_ANY).length !== 2
  ) {
    throw new Error("scene.wgsl analytic traversal changed");
  }
  const source = sceneWgsl
    .replaceAll(LINEAR_CLOSEST, BVH_CLOSEST)
    .replace(LINEAR_ANY, BVH_ANY);
  return `${source}\n${sceneSphereBvhWgsl}`;
};

/** Keep sparse scenes on the original shader to avoid extra work and BDPT compile stalls. */
export const composeScene = (
  withMesh: boolean,
  withSphereBvh = false,
): string => {
  let source = withSphereBvh ? withSphereTraversal() : sceneWgsl;
  if (!withMesh) return source;
  for (const name of MESH_WRAPPED_FUNCTIONS) {
    const declaration = `fn ${name}(`;
    if (source.split(declaration).length !== 2) {
      throw new Error(`scene.wgsl must declare ${name} exactly once`);
    }
    source = source.replace(declaration, `fn ${name}Analytic(`);
  }
  return `${source}\n${sceneMeshWgsl}`;
};
