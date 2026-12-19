import { triangleCount } from "@/gi/mesh";
import { rotationRows } from "@/gi/mesh-instances";
import { collectMeshEmitters, instanceEmitterBases } from "@/gi/mesh-lights";
import type { MeshLayout, PackedMesh } from "@/gi/mesh-pack";
import { meshLayout, meshShadingStride, packMeshRegion } from "@/gi/mesh-pack";
import type { MeshWorld } from "@/gi/mesh-world";
import { surfaceBases } from "@/gi/mesh-world";

export type MeshRasterDraw = {
  readonly triangles: number;
  readonly instances: number;
  readonly firstInstance: number;
};

const RECORD_FLOATS = 8;
const RECORDS_PER_INSTANCE = 2;

export type WorldLayout = {
  readonly header: number;
  readonly instances: number;
  readonly topLevel: number;
  readonly prototypes: readonly MeshLayout[];
  readonly triangleBases: readonly number[];
  readonly shadingRowBases: readonly number[];
  readonly shadingRows: number;
  readonly end: number;
};

export const worldLayout = (world: MeshWorld, start: number): WorldLayout => {
  const header = start;
  const instances = header + 1;
  const topLevel = instances + world.instances.length * RECORDS_PER_INSTANCE;
  let next = topLevel + world.topLevel.nodeCount;
  let triangles = 0;
  let rows = 0;
  const triangleBases: number[] = [];
  const shadingRowBases: number[] = [];
  const prototypes = world.prototypes.map((prototype) => {
    const layout = meshLayout(prototype, next);
    next = layout.end;
    triangleBases.push(triangles);
    shadingRowBases.push(rows);
    triangles += triangleCount(prototype.mesh);
    rows += triangleCount(prototype.mesh) * meshShadingStride(prototype);
    return layout;
  });
  return {
    header,
    instances,
    topLevel,
    prototypes,
    triangleBases,
    shadingRowBases,
    shadingRows: rows,
    end: next,
  };
};

export type PackedWorld = PackedMesh & {
  readonly rasterInstanceIds: Uint32Array<ArrayBuffer>;
  readonly rasterDraws: readonly MeshRasterDraw[];
};

export const packMeshWorld = (
  world: MeshWorld,
  start: number,
  firstEmitter = 0,
): PackedWorld => {
  const layout = worldLayout(world, start);
  const records = new Float32Array((layout.end - start) * RECORD_FLOATS);
  const at = (record: number): number => (record - start) * RECORD_FLOATS;
  records.set(
    [
      layout.instances,
      world.instances.length,
      layout.topLevel,
      world.topLevel.nodeCount,
    ],
    at(layout.header),
  );
  const bases = surfaceBases(world);
  const emitterBases = instanceEmitterBases(world, firstEmitter);
  world.instances.forEach(({ prototypeId, transform }, id) => {
    const [r0, r1, r2] = rotationRows(transform);
    const { translation, scale } = transform;
    const base = at(layout.instances + id * RECORDS_PER_INSTANCE);
    const prototype = world.prototypes[prototypeId];
    const hasEmitters =
      prototype !== undefined && collectMeshEmitters(prototype).length > 0;
    records.set([...r0, translation.x, ...r1, translation.y], base);
    records.set(
      [
        ...r2,
        translation.z,
        scale,
        layout.prototypes[prototypeId]?.header ?? 0,
        bases[id] ?? 0,
        hasEmitters ? (emitterBases[id] ?? 0) : 0,
      ],
      base + RECORD_FLOATS,
    );
  });
  records.set(world.topLevel.nodes, at(layout.topLevel));
  const positions: Float32Array[] = [];
  const shading: Float32Array[] = [];
  world.prototypes.forEach((prototype, p) => {
    const prototypeLayout = layout.prototypes[p];
    if (prototypeLayout === undefined) throw new RangeError(`No layout ${p}`);
    const packed = packMeshRegion(
      prototype,
      prototypeLayout.header,
      new Map(
        collectMeshEmitters(prototype).map(({ triangleIndex }, local) => [
          triangleIndex,
          local,
        ]),
      ),
      {
        triangle: layout.triangleBases[p] ?? 0,
        shadingRow: layout.shadingRowBases[p] ?? 0,
      },
    );
    records.set(packed.clusterRecords, at(prototypeLayout.header));
    positions.push(packed.positions);
    shading.push(packed.shading);
  });
  const join = (parts: Float32Array[]): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  };
  const draws: MeshRasterDraw[] = [];
  const ids: number[] = [];
  world.prototypes.forEach((prototype, p) => {
    const first = ids.length;
    world.instances.forEach(({ prototypeId }, id) => {
      if (prototypeId === p) ids.push(id);
    });
    if (ids.length > first) {
      draws.push({
        triangles: triangleCount(prototype.mesh),
        instances: ids.length - first,
        firstInstance: first,
      });
    }
  });
  return {
    clusterRecords: records,
    positions: join(positions),
    shading: join(shading),
    rasterInstanceIds: Uint32Array.from(ids),
    rasterDraws: draws,
  };
};
