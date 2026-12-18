import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";
import sceneMeshTextureWgsl from "@/gi/shaders/scene-mesh-texture.wgsl?raw";
import sceneSphereBvhWgsl from "@/gi/shaders/scene-sphere-bvh.wgsl?raw";

const RENAMED_TRACERS = [
  "traceScene",
  "traceScenePrimary",
  "traceOccludedClusters",
] as const;

const QUAD_SAMPLE = "s.pos = q.origin.xyz + q.u.xyz * u1 + q.v.xyz * u2;";
const MESH_SAMPLE = "s.pos = sampleLightPoint(q, vec2f(u1, u2));";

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

const NODE_READS = [
  "    let record = clusters[nodeBase + node];\n",
  "    let record = clusters[topBase + index];\n",
] as const;

const withNodeVisitCount = (mesh: string): string => {
  for (const read of NODE_READS) {
    if (mesh.split(read).length !== 3) {
      throw new Error(
        "scene-mesh.wgsl must read each kind of BVH node in exactly two loops",
      );
    }
  }
  if (
    mesh.split("clusters[nodeBase").length !== 3 ||
    mesh.split("clusters[topBase").length !== 3
  ) {
    throw new Error(
      "scene-mesh.wgsl reads a BVH node outside the counted loops",
    );
  }
  return NODE_READS.reduce(
    (source, read) =>
      source.replaceAll(read, `${read}    nodeVisits = nodeVisits + 1u;\n`),
    `var<private> nodeVisits: u32;\n${mesh}`,
  );
};

const INSTANCED_READ = "return (uni.flags & FLAG_INSTANCED) != 0u;";

const withInstancing = (mesh: string, instanced: boolean): string => {
  if (mesh.split(INSTANCED_READ).length !== 2) {
    throw new Error("scene-mesh.wgsl must test FLAG_INSTANCED exactly once");
  }
  return mesh.replace(INSTANCED_READ, `return ${instanced};`);
};

/** Keep sparse scenes on the original shader to avoid extra work and BDPT compile stalls. */
export const composeScene = (
  withMesh: boolean,
  withSphereBvh = false,
  geometricEmitterNormals = false,
  countNodeVisits = false,
  instanced = false,
): string => {
  let source = withSphereBvh ? withSphereTraversal() : sceneWgsl;
  if (!withMesh) return source;
  if (source.split(QUAD_SAMPLE).length !== 2) {
    throw new Error("scene.wgsl quad sampling changed");
  }
  source = source.replace(QUAD_SAMPLE, MESH_SAMPLE);
  for (const name of RENAMED_TRACERS) {
    const declaration = `fn ${name}(`;
    if (source.split(declaration).length !== 2) {
      throw new Error(`scene.wgsl must declare ${name} exactly once`);
    }
    source = source.replace(declaration, `fn ${name}Analytic(`);
  }
  const mesh = withInstancing(sceneMeshWgsl, instanced);
  return `${source}\nconst GEOMETRIC_EMITTER_NORMALS = ${geometricEmitterNormals};\n${sceneMeshTextureWgsl}\n${countNodeVisits ? withNodeVisitCount(mesh) : mesh}`;
};
