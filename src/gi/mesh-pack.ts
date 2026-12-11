import type { SceneMesh } from "@/gi/mesh";
import {
  MESH_MATERIAL_RECORDS,
  MESH_TRIANGLE_RECORDS,
  triangleCount,
} from "@/gi/mesh";
import {
  atlasFloatCount,
  encodeTileOrigin,
  encodeTileShape,
  MESH_UV_RECORDS,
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

export type MeshLayout = {
  readonly header: number;
  readonly nodes: number;
  readonly triangles: number;
  readonly materials: number;
  readonly uvs: number;
  readonly atlas: number;
  readonly end: number;
};

export const meshLayout = (sceneMesh: SceneMesh, start: number): MeshLayout => {
  const header = start;
  const nodes = header + 1;
  const triangles = nodes + sceneMesh.bvh.nodeCount;
  const materials =
    triangles + triangleCount(sceneMesh.mesh) * MESH_TRIANGLE_RECORDS;
  const uvs =
    materials + sceneMesh.mesh.materials.length * MESH_MATERIAL_RECORDS;
  const { texture } = sceneMesh.mesh;
  const atlas =
    texture === undefined
      ? uvs
      : uvs + triangleCount(sceneMesh.mesh) * MESH_UV_RECORDS;
  const end =
    texture === undefined
      ? atlas
      : atlas + Math.ceil(atlasFloatCount(texture.atlas.length) / 8);
  return { header, nodes, triangles, materials, uvs, atlas, end };
};

/**
 * Records after the clusters: header (offsets), nodes, triangles, materials, then
 * with a texture UVs and atlas (`MeshTexture`; header `hi` = their offsets, atlas side).
 * Triangle = `p0.xyz, mat, p1.xyz, n0.u, p2.xyz, n0.v, n1.uv, n2.uv` (oct normals).
 * Emissive triangles encode their packed surface index as `-(index + 1)` in mat.
 */
export const packMeshRegion = (
  sceneMesh: SceneMesh,
  start: number,
  emitters?: ReadonlyMap<number, number>,
): Float32Array => {
  const layout = meshLayout(sceneMesh, start);
  const out = new Float32Array((layout.end - start) * 8);
  out.set(
    [
      layout.nodes,
      layout.triangles,
      layout.materials,
      sceneMesh.mesh.normals ? 1 : 0,
      sceneMesh.mesh.texture ? layout.uvs : 0,
      sceneMesh.mesh.texture ? layout.atlas : 0,
      sceneMesh.mesh.texture?.atlasSide ?? 0,
      0,
    ],
    0,
  );
  out.set(new Float32Array(sceneMesh.bvh.nodes), (layout.nodes - start) * 8);
  const { mesh, bvh } = sceneMesh;
  const { normals } = mesh;
  bvh.order.forEach((source, i) => {
    const base = (layout.triangles - start + i * MESH_TRIANGLE_RECORDS) * 8;
    const p = source * 9;
    out.set(mesh.positions.subarray(p, p + 3), base);
    const emitter = emitters?.get(i);
    out[base + 3] =
      emitter === undefined ? (mesh.materialIds[source] ?? 0) : -(emitter + 1);
    out.set(mesh.positions.subarray(p + 3, p + 6), base + 4);
    out.set(mesh.positions.subarray(p + 6, p + 9), base + 8);
    if (normals !== undefined) {
      for (let k = 0; k < 3; k++) {
        const [u, v] = octEncode(
          normals[p + k * 3] ?? 0,
          normals[p + k * 3 + 1] ?? 0,
          normals[p + k * 3 + 2] ?? 0,
        );
        const slots = [
          [base + 7, base + 11],
          [base + 12, base + 13],
          [base + 14, base + 15],
        ][k];
        if (slots !== undefined) {
          out[slots[0] ?? 0] = u;
          out[slots[1] ?? 0] = v;
        }
      }
    }
  });
  mesh.materials.forEach((material, i) => {
    const base = (layout.materials - start + i * MESH_MATERIAL_RECORDS) * 8;
    const tile = mesh.texture?.tiles[i];
    out.set(
      [
        material.albedo.x,
        material.albedo.y,
        material.albedo.z,
        encodeTileOrigin(tile),
      ],
      base,
    );
    out.set(
      [
        material.emission.x,
        material.emission.y,
        material.emission.z,
        encodeTileShape(tile) +
          (material.surface === "water" ? GPU_SURFACE_WATER : 0),
      ],
      base + 4,
    );
  });
  const { texture } = mesh;
  if (texture !== undefined) {
    bvh.order.forEach((source, i) => {
      out.set(
        texture.uvs.subarray(source * 6, source * 6 + 6),
        (layout.uvs - start + i * MESH_UV_RECORDS) * 8,
      );
    });
    out.set(packAtlasBytes(texture.atlas), (layout.atlas - start) * 8);
  }
  return out;
};
