import { vec3 } from "@/gi/math";
import type { MeshBvh, SceneMesh, TriangleMesh } from "@/gi/mesh";
import {
  MESH_NODE_FLOATS,
  MESH_RECORD_LIMIT,
  MESH_STACK_DEPTH,
} from "@/gi/mesh";

const MAGIC = 0x424d4757;
const VERSION = 1;
const HEADER_WORDS = 8;
const FLAG_NORMALS = 1;
const MAX_COUNT = MESH_RECORD_LIMIT;

export class MeshFileError extends Error {}

const sectionFloats = (
  triangles: number,
  nodes: number,
  materials: number,
  normals: boolean,
): number =>
  nodes * MESH_NODE_FLOATS +
  triangles * 9 * (normals ? 2 : 1) +
  triangles +
  materials * 6;

/**
 * Little-endian: 8 header words (magic, version, triangles, nodes, materials,
 * flags, depth, 0), then nodes, positions, normals?, material ids, materials.
 */
export const encodeMesh = (sceneMesh: SceneMesh): ArrayBuffer => {
  const { mesh, bvh } = sceneMesh;
  const triangles = mesh.materialIds.length;
  const normals = mesh.normals !== undefined;
  const words =
    HEADER_WORDS +
    sectionFloats(triangles, bvh.nodeCount, mesh.materials.length, normals);
  const out = new ArrayBuffer(words * 4);
  const u32 = new Uint32Array(out);
  const f32 = new Float32Array(out);
  u32.set(
    [
      MAGIC,
      VERSION,
      triangles,
      bvh.nodeCount,
      mesh.materials.length,
      normals ? FLAG_NORMALS : 0,
      bvh.maxDepth,
      0,
    ],
    0,
  );
  let at = HEADER_WORDS;
  f32.set(new Float32Array(bvh.nodes), at);
  at += bvh.nodeCount * MESH_NODE_FLOATS;
  bvh.order.forEach((source, i) => {
    f32.set(mesh.positions.subarray(source * 9, source * 9 + 9), at + i * 9);
  });
  at += triangles * 9;
  const { normals: sourceNormals } = mesh;
  if (sourceNormals !== undefined) {
    bvh.order.forEach((source, i) => {
      f32.set(sourceNormals.subarray(source * 9, source * 9 + 9), at + i * 9);
    });
    at += triangles * 9;
  }
  bvh.order.forEach((source, i) => {
    u32[at + i] = mesh.materialIds[source] ?? 0;
  });
  at += triangles;
  mesh.materials.forEach((material, i) => {
    f32.set(
      [
        material.albedo.x,
        material.albedo.y,
        material.albedo.z,
        material.emission.x,
        material.emission.y,
        material.emission.z,
      ],
      at + i * 6,
    );
  });
  return out;
};

const fail = (reason: string): never => {
  throw new MeshFileError(`Invalid mesh file: ${reason}`);
};

export const decodeMesh = (buffer: ArrayBuffer): SceneMesh => {
  if (buffer.byteLength < HEADER_WORDS * 4 || buffer.byteLength % 4 !== 0) {
    fail("size is not a whole number of words");
  }
  const u32 = new Uint32Array(buffer);
  const word = (index: number): number => u32[index] ?? 0;
  const magic = word(0);
  const version = word(1);
  const triangles = word(2);
  const nodeCount = word(3);
  const materialCount = word(4);
  const flags = word(5);
  const depth = word(6);
  if (magic !== MAGIC) fail("wrong magic");
  if (version !== VERSION) fail(`unsupported version ${String(version)}`);
  if (triangles < 1 || triangles >= MAX_COUNT) fail("triangle count");
  if (nodeCount < 1 || nodeCount >= MAX_COUNT) fail("node count");
  if (materialCount < 1 || materialCount >= MAX_COUNT) fail("material count");
  if (depth >= MESH_STACK_DEPTH) fail("tree too deep for the traversal stack");
  const normals = (flags & FLAG_NORMALS) !== 0;
  const expected =
    HEADER_WORDS + sectionFloats(triangles, nodeCount, materialCount, normals);
  if (u32.length !== expected) fail("section sizes do not add up");

  const f32 = new Float32Array(buffer);
  let at = HEADER_WORDS;
  const nodes = f32.slice(at, at + nodeCount * MESH_NODE_FLOATS);
  at += nodeCount * MESH_NODE_FLOATS;
  const positions = f32.slice(at, at + triangles * 9);
  at += triangles * 9;
  let normalData: Float32Array | undefined;
  if (normals) {
    normalData = f32.slice(at, at + triangles * 9);
    at += triangles * 9;
  }
  const materialIds = u32.slice(at, at + triangles);
  at += triangles;
  const materialFloats = f32.subarray(at, at + materialCount * 6);

  for (const value of positions) {
    if (!Number.isFinite(value)) fail("non-finite position");
  }
  for (const value of normalData ?? []) {
    if (!Number.isFinite(value)) fail("non-finite normal");
  }
  for (const value of materialFloats) {
    if (!Number.isFinite(value)) fail("non-finite material");
  }
  for (const id of materialIds) {
    if (id >= materialCount) fail("material id out of range");
  }
  for (let n = 0; n < nodeCount; n++) {
    const base = n * MESH_NODE_FLOATS;
    const first = nodes[base + 3] ?? 0;
    const count = nodes[base + 7] ?? 0;
    if (!Number.isInteger(first) || !Number.isInteger(count) || count < 0) {
      fail("node fields");
    }
    if (
      count > 0
        ? first + count > triangles
        : first <= n || first + 1 >= nodeCount
    ) {
      fail("node reference out of range");
    }
    for (let k = 0; k < 3; k++) {
      const lo = nodes[base + k] ?? 0;
      const hi = nodes[base + 4 + k] ?? 0;
      if (!(lo <= hi)) fail("node bounds");
    }
  }

  const materials = Array.from({ length: materialCount }, (_, i) => ({
    albedo: vec3(
      materialFloats[i * 6] ?? 0,
      materialFloats[i * 6 + 1] ?? 0,
      materialFloats[i * 6 + 2] ?? 0,
    ),
    emission: vec3(
      materialFloats[i * 6 + 3] ?? 0,
      materialFloats[i * 6 + 4] ?? 0,
      materialFloats[i * 6 + 5] ?? 0,
    ),
  }));
  const mesh: TriangleMesh = {
    positions,
    ...(normalData ? { normals: normalData } : {}),
    materialIds,
    materials,
  };
  const order = new Uint32Array(triangles);
  for (let i = 0; i < triangles; i++) order[i] = i;
  const bvh: MeshBvh = {
    nodes: nodes.buffer,
    nodeCount,
    order,
    maxDepth: depth,
  };
  return { mesh, bvh };
};
