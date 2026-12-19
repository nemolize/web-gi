import type { SceneMesh } from "@/gi/mesh";
import { MESH_MATERIAL_RECORDS, triangleCount } from "@/gi/mesh";
import {
  atlasFloatCount,
  encodeTileOrigin,
  encodeTileShape,
  packAtlasBytes,
} from "@/gi/mesh-texture";

export const octEncode = (
  x: number,
  y: number,
  z: number,
): [number, number] => {
  const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let u = l1 > 0 ? x / l1 : 0;
  let v = l1 > 0 ? y / l1 : 0;
  if (z < 0) {
    const nu = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    const nv = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
    u = nu;
    v = nv;
  }
  return [u, v];
};

// The low 18 bits of the packed material are reserved for texture size and flags.
const GPU_SURFACE_WATER = 2 ** 18;
const GPU_SURFACE_MIRROR = 2 ** 19;
const GPU_SURFACE_CUTAWAY = 2 ** 20;

export const MESH_POSITION_BYTES = 40;
export const MESH_POSITION_VEC2S = MESH_POSITION_BYTES / 8;
const POSITION_FLOATS = MESH_POSITION_BYTES / 4;
export const SHADING_NORMAL_VEC2S = 3;
const SHADING_UV_VEC2S = 3;

export const meshShadingStride = (sceneMesh: SceneMesh): number => {
  if (sceneMesh.mesh.texture !== undefined) {
    return SHADING_NORMAL_VEC2S + SHADING_UV_VEC2S;
  }
  return sceneMesh.mesh.normals === undefined ? 0 : SHADING_NORMAL_VEC2S;
};

export type MeshLayout = {
  readonly header: number;
  readonly nodes: number;
  readonly materials: number;
  readonly atlas: number;
  readonly end: number;
};

export const meshPositionBytes = (sceneMesh: SceneMesh): number =>
  triangleCount(sceneMesh.mesh) * MESH_POSITION_BYTES;

export const meshShadingBytes = (sceneMesh: SceneMesh): number =>
  triangleCount(sceneMesh.mesh) * meshShadingStride(sceneMesh) * 8;

export const meshLayout = (sceneMesh: SceneMesh, start: number): MeshLayout => {
  const header = start;
  const nodes = header + 1;
  const materials = nodes + sceneMesh.bvh.nodeCount;
  const atlas =
    materials + sceneMesh.mesh.materials.length * MESH_MATERIAL_RECORDS;
  const { texture } = sceneMesh.mesh;
  const end =
    texture === undefined
      ? atlas
      : atlas + Math.ceil(atlasFloatCount(texture.atlas.length) / 8);
  return { header, nodes, materials, atlas, end };
};

export type PackedMesh = {
  readonly clusterRecords: Float32Array<ArrayBuffer>;
  readonly positions: Float32Array<ArrayBuffer>;
  readonly shading: Float32Array<ArrayBuffer>;
};

export type PrototypeOffsets = {
  readonly triangle: number;
  readonly shadingRow: number;
};

const FLAT_OFFSETS: PrototypeOffsets = { triangle: 0, shadingRow: 0 };

/**
 * Header: `lo` = nodes, shading stride, materials, normals flag; `hi` = first
 * triangle, atlas, atlas side, first shading row.
 */
export const packMeshRegion = (
  sceneMesh: SceneMesh,
  start: number,
  emitters?: ReadonlyMap<number, number>,
  offsets: PrototypeOffsets = FLAT_OFFSETS,
): PackedMesh => {
  const layout = meshLayout(sceneMesh, start);
  const { mesh, bvh } = sceneMesh;
  const { normals, texture } = mesh;
  const stride = meshShadingStride(sceneMesh);
  const rest = new Float32Array((layout.end - start) * 8);
  rest.set(
    [
      layout.nodes,
      stride,
      layout.materials,
      normals ? 1 : 0,
      offsets.triangle,
      texture ? layout.atlas : 0,
      texture?.atlasSide ?? 0,
      offsets.shadingRow,
    ],
    0,
  );
  rest.set(new Float32Array(bvh.nodes), (layout.nodes - start) * 8);
  const positions = new Float32Array(bvh.order.length * POSITION_FLOATS);
  const shading = new Float32Array(bvh.order.length * stride * 2);
  bvh.order.forEach((source, i) => {
    const p = source * 9;
    const base = i * POSITION_FLOATS;
    positions.set(mesh.positions.subarray(p, p + 9), base);
    const emitter = emitters?.get(i);
    positions[base + 9] =
      emitter === undefined ? (mesh.materialIds[source] ?? 0) : -(emitter + 1);
    const row = i * stride * 2;
    if (normals !== undefined) {
      for (let k = 0; k < 3; k++) {
        const [u, v] = octEncode(
          normals[p + k * 3] ?? 0,
          normals[p + k * 3 + 1] ?? 0,
          normals[p + k * 3 + 2] ?? 0,
        );
        shading[row + k * 2] = u;
        shading[row + k * 2 + 1] = v;
      }
    }
    if (texture !== undefined) {
      shading.set(
        texture.uvs.subarray(source * 6, source * 6 + 6),
        row + SHADING_NORMAL_VEC2S * 2,
      );
    }
  });
  mesh.materials.forEach((material, i) => {
    const base = (layout.materials - start + i * MESH_MATERIAL_RECORDS) * 8;
    const tile = texture?.tiles[i];
    rest.set(
      [
        material.albedo.x,
        material.albedo.y,
        material.albedo.z,
        encodeTileOrigin(tile),
      ],
      base,
    );
    rest.set(
      [
        material.emission.x,
        material.emission.y,
        material.emission.z,
        encodeTileShape(tile) +
          (material.surface === "water"
            ? GPU_SURFACE_WATER
            : material.surface === "mirror"
              ? GPU_SURFACE_MIRROR +
                (material.cutaway === true ? GPU_SURFACE_CUTAWAY : 0)
              : 0),
      ],
      base + 4,
    );
  });
  if (texture !== undefined) {
    rest.set(packAtlasBytes(texture.atlas), (layout.atlas - start) * 8);
  }
  return { clusterRecords: rest, positions, shading };
};
