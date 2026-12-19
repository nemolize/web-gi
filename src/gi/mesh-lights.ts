import type { Vec3 } from "@/gi/math";
import { cross, dot, length, scale, sub, vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { toWorld, toWorldDirection, toWorldNormal } from "@/gi/mesh-instances";
import type { InstanceTransform, MeshWorld } from "@/gi/mesh-world";
import type { PlanarSurface } from "@/gi/scene";

export type MeshEmitter = {
  readonly triangleIndex: number;
  readonly geometry: PlanarSurface;
};

const LUMINANCE = vec3(0.2126, 0.7152, 0.0722);

export const emittedPower = (surface: PlanarSurface): number =>
  dot(surface.material.emission, LUMINANCE) * surface.area * Math.PI;

const emitsLight = ({ emission }: { readonly emission: Vec3 }): boolean =>
  dot(emission, LUMINANCE) > 0;

const prototypeEmitters = new WeakMap<SceneMesh, readonly MeshEmitter[]>();

export const collectMeshEmitters = (
  sceneMesh: SceneMesh,
): readonly MeshEmitter[] => {
  const cached = prototypeEmitters.get(sceneMesh);
  if (cached !== undefined) return cached;
  const emitters = findMeshEmitters(sceneMesh);
  prototypeEmitters.set(sceneMesh, emitters);
  return emitters;
};

const findMeshEmitters = ({ mesh, bvh }: SceneMesh): MeshEmitter[] => {
  const emits = mesh.materials.map(emitsLight);
  if (!emits.some(Boolean)) return [];

  const emitters: MeshEmitter[] = [];
  const positionAt = (offset: number) =>
    vec3(
      mesh.positions[offset] ?? 0,
      mesh.positions[offset + 1] ?? 0,
      mesh.positions[offset + 2] ?? 0,
    );

  bvh.order.forEach((source, triangleIndex) => {
    const materialIndex = mesh.materialIds[source] ?? 0;
    const material = mesh.materials[materialIndex];
    if (emits[materialIndex] !== true || material === undefined) return;

    const offset = source * 9;
    const origin = positionAt(offset);
    const u = sub(positionAt(offset + 3), origin);
    const v = sub(positionAt(offset + 6), origin);
    const crossProduct = cross(u, v);
    const twiceArea = length(crossProduct);
    if (twiceArea === 0) return;
    emitters.push({
      triangleIndex,
      geometry: {
        origin,
        u,
        v,
        normal: scale(crossProduct, 1 / twiceArea),
        area: twiceArea / 2,
        material,
      },
    });
  });
  return emitters;
};

export const placeEmitter = (
  transform: InstanceTransform,
  { origin, u, v, normal, area, material }: PlanarSurface,
): PlanarSurface => ({
  origin: toWorld(transform, origin),
  u: toWorldDirection(transform, u),
  v: toWorldDirection(transform, v),
  normal: toWorldNormal(transform, normal),
  area: area * transform.scale * transform.scale,
  material,
});

export const collectWorldEmitters = (world: MeshWorld): MeshEmitter[] =>
  world.instances.flatMap(({ prototypeId, transform }) => {
    const prototype = world.prototypes[prototypeId];
    if (prototype === undefined) return [];
    return collectMeshEmitters(prototype).map(
      ({ triangleIndex, geometry }): MeshEmitter => ({
        triangleIndex,
        geometry: placeEmitter(transform, geometry),
      }),
    );
  });

export const instanceEmitterBases = (
  world: MeshWorld,
  firstQuad: number,
): number[] => {
  let next = firstQuad;
  return world.instances.map(({ prototypeId }) => {
    const base = next;
    const prototype = world.prototypes[prototypeId];
    next += prototype === undefined ? 0 : collectMeshEmitters(prototype).length;
    return base;
  });
};
