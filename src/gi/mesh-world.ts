import type { Vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { triangleCount } from "@/gi/mesh";
import type { TopLevel } from "@/gi/mesh-instances";
import { buildTopLevel, transformedBounds } from "@/gi/mesh-instances";
import { hasEmissiveMaterial } from "@/gi/mesh-lights";
import {
  assertSurfaceRange,
  MESH_ID_BASE,
  meshSurfaceId,
} from "@/gi/surface-id";

/** Unit quaternion `x, y, z, w`. */
export type Rotation = readonly [number, number, number, number];

export type InstanceTransform = {
  readonly translation: Vec3;
  readonly rotation: Rotation;
  readonly scale: number;
};

export type MeshInstance = {
  readonly prototypeId: number;
  readonly transform: InstanceTransform;
};

/**
 * Prototypes in local coordinates (triangles in BVH order, the order `.wgmb`
 * stores them) and the instances placing them. A prototype id is its index.
 */
export type MeshWorld = {
  readonly prototypes: readonly SceneMesh[];
  readonly instances: readonly MeshInstance[];
  readonly topLevel: TopLevel;
};

export const IDENTITY_TRANSFORM: InstanceTransform = {
  translation: { x: 0, y: 0, z: 0 },
  rotation: [0, 0, 0, 1],
  scale: 1,
};

export const isIdentityTransform = ({
  translation,
  rotation,
  scale,
}: InstanceTransform): boolean =>
  translation.x === 0 &&
  translation.y === 0 &&
  translation.z === 0 &&
  rotation.length === 4 &&
  rotation[0] === 0 &&
  rotation[1] === 0 &&
  rotation[2] === 0 &&
  rotation[3] === 1 &&
  scale === 1;

const isValidTransform = ({
  translation,
  rotation,
  scale,
}: InstanceTransform): boolean => {
  const length = Math.hypot(...rotation);
  return (
    [translation.x, translation.y, translation.z, ...rotation].every(
      Number.isFinite,
    ) &&
    Math.abs(length - 1) < 1e-6 &&
    Number.isFinite(scale) &&
    scale > 0
  );
};

export const surfaceBases = (world: MeshWorld): number[] => {
  let total = 0;
  const bases = world.instances.map(({ prototypeId }) => {
    const prototype = world.prototypes[prototypeId];
    if (prototype === undefined) {
      throw new RangeError(`Instance names missing prototype ${prototypeId}`);
    }
    const base = total;
    total += triangleCount(prototype.mesh);
    return base;
  });
  assertSurfaceRange(0, total);
  return bases;
};

const rootBounds = ({ bvh }: SceneMesh) => {
  const words = new Float32Array(bvh.nodes, 0, 8);
  return {
    min: { x: words[0] ?? 0, y: words[1] ?? 0, z: words[2] ?? 0 },
    max: { x: words[4] ?? 0, y: words[5] ?? 0, z: words[6] ?? 0 },
  };
};

export const isFlatWorld = (
  prototypes: readonly SceneMesh[],
  instances: readonly MeshInstance[],
): boolean =>
  prototypes.length === 1 &&
  instances.length === 1 &&
  instances[0]?.prototypeId === 0 &&
  instances[0] !== undefined &&
  isIdentityTransform(instances[0].transform);

export const makeMeshWorld = (
  prototypes: readonly SceneMesh[],
  instances: readonly MeshInstance[],
): MeshWorld => {
  if (prototypes.length === 0)
    throw new RangeError("A world needs a prototype");
  if (instances.length === 0) throw new RangeError("A world needs an instance");
  instances.forEach(({ transform }, index) => {
    if (!isValidTransform(transform)) {
      throw new RangeError(`Instance ${index} has an invalid transform`);
    }
  });
  if (
    !isFlatWorld(prototypes, instances) &&
    prototypes.some(({ mesh }) => hasEmissiveMaterial(mesh))
  ) {
    throw new RangeError(
      "An instanced world takes non-emissive prototypes only",
    );
  }
  const topLevel = buildTopLevel(
    instances.map(({ prototypeId, transform }) => {
      const prototype = prototypes[prototypeId];
      if (prototype === undefined) {
        throw new RangeError(`Instance names missing prototype ${prototypeId}`);
      }
      return transformedBounds(transform, rootBounds(prototype));
    }),
  );
  const world: MeshWorld = { prototypes, instances, topLevel };
  surfaceBases(world);
  return world;
};

export const identityMeshWorld = (mesh: SceneMesh): MeshWorld =>
  makeMeshWorld([mesh], [{ prototypeId: 0, transform: IDENTITY_TRANSFORM }]);

export const requireFlatMesh = (world: MeshWorld): SceneMesh => {
  const [prototype] = world.prototypes;
  if (
    !isFlatWorld(world.prototypes, world.instances) ||
    prototype === undefined
  ) {
    throw new RangeError(
      "Flat rendering needs one prototype, one identity instance",
    );
  }
  return prototype;
};

export const worldSurfaceId = (
  world: MeshWorld,
  instanceId: number,
  localTriangle: number,
): number => {
  const instance = world.instances[instanceId];
  const prototype =
    instance === undefined ? undefined : world.prototypes[instance.prototypeId];
  if (
    prototype === undefined ||
    !Number.isSafeInteger(localTriangle) ||
    localTriangle < 0 ||
    localTriangle >= triangleCount(prototype.mesh)
  ) {
    throw new RangeError(
      `No surface ${localTriangle} of instance ${instanceId}`,
    );
  }
  return meshSurfaceId(surfaceBases(world)[instanceId] ?? 0, localTriangle);
};

export const decodeSurfaceId = (
  world: MeshWorld,
  surfaceId: number,
): { instanceId: number; localTriangle: number } | undefined => {
  const ordinal = surfaceId - MESH_ID_BASE;
  const bases = surfaceBases(world);
  for (let instanceId = bases.length - 1; instanceId >= 0; instanceId--) {
    const base = bases[instanceId] ?? 0;
    const prototype =
      world.prototypes[world.instances[instanceId]?.prototypeId ?? -1];
    if (prototype === undefined || ordinal < base) continue;
    const localTriangle = ordinal - base;
    return localTriangle < triangleCount(prototype.mesh)
      ? { instanceId, localTriangle }
      : undefined;
  }
  return undefined;
};
