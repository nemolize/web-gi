import type { Vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { triangleCount } from "@/gi/mesh";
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

export type TopLevel = {
  readonly kind: "leaf";
  readonly instanceIds: readonly number[];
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
  const world: MeshWorld = {
    prototypes,
    instances,
    topLevel: { kind: "leaf", instanceIds: instances.map((_, i) => i) },
  };
  surfaceBases(world);
  return world;
};

export const identityMeshWorld = (mesh: SceneMesh): MeshWorld =>
  makeMeshWorld([mesh], [{ prototypeId: 0, transform: IDENTITY_TRANSFORM }]);

/**
 * The mesh the flat renderer draws. Anything but one prototype with one
 * identity instance is refused: no shader places an instance yet.
 */
export const requireFlatMesh = (world: MeshWorld): SceneMesh => {
  const [instance] = world.instances;
  const [prototype] = world.prototypes;
  if (
    world.instances.length !== 1 ||
    world.prototypes.length !== 1 ||
    instance === undefined ||
    prototype === undefined ||
    instance.prototypeId !== 0 ||
    !isIdentityTransform(instance.transform)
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
