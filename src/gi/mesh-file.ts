import { vec3 } from "@/gi/math";
import type { MeshBvh, MeshMaterial, SceneMesh, TriangleMesh } from "@/gi/mesh";
import {
  gatherByOrder,
  MESH_NODE_FLOATS,
  MESH_RECORD_LIMIT,
  MESH_STACK_DEPTH,
} from "@/gi/mesh";
import type { MeshTexture, MeshTile } from "@/gi/mesh-texture";
import { MESH_ATLAS_MAX, meshTileValid } from "@/gi/mesh-texture";

const MAGIC = 0x424d4757;
const VERSION = 1;
const TEXTURED_VERSION = 2;
const HEADER_WORDS = 8;
const FLAG_NORMALS = 1;
const FLAG_TEXTURE = 2;
const FLAG_SURFACE_TYPES = 4;
const FILE_SURFACE_WATER = 1;
const FILE_SURFACE_MIRROR = 2;
const TILE_WORDS = 5;
const FILE_TILE_TEXTURED = 1;
const FILE_TILE_MASKED = 2;
const MAX_COUNT = MESH_RECORD_LIMIT;

export class MeshFileError extends Error {}

const textureWords = (
  triangles: number,
  materials: number,
  atlasSide: number,
): number => triangles * 6 + materials * TILE_WORDS + atlasSide * atlasSide;

const sectionFloats = (
  triangles: number,
  nodes: number,
  materials: number,
  normals: boolean,
  surfaceTypes: boolean,
  atlasSide = 0,
): number =>
  nodes * MESH_NODE_FLOATS +
  triangles * 9 * (normals ? 2 : 1) +
  triangles +
  materials * (surfaceTypes ? 7 : 6) +
  (atlasSide > 0 ? textureWords(triangles, materials, atlasSide) : 0);

const fileSurfaceType = (surface: MeshMaterial["surface"]): number =>
  surface === "water"
    ? FILE_SURFACE_WATER
    : surface === "mirror"
      ? FILE_SURFACE_MIRROR
      : 0;

/**
 * Little-endian: 8 header words (magic, version, triangles, nodes, materials,
 * flags, depth, atlas side), then nodes, positions, normals?, material ids,
 * materials, optional surface types; version 2 adds UVs, a tile table and the atlas.
 */
export const encodeMesh = (sceneMesh: SceneMesh): ArrayBuffer => {
  const { mesh, bvh } = sceneMesh;
  const triangles = mesh.materialIds.length;
  const normals = mesh.normals !== undefined;
  const surfaceTypes = mesh.materials.some(
    ({ surface }) => surface !== undefined,
  );
  const { texture } = mesh;
  const atlasSide = texture?.atlasSide ?? 0;
  const words =
    HEADER_WORDS +
    sectionFloats(
      triangles,
      bvh.nodeCount,
      mesh.materials.length,
      normals,
      surfaceTypes,
      atlasSide,
    );
  const out = new ArrayBuffer(words * 4);
  const u32 = new Uint32Array(out);
  const f32 = new Float32Array(out);
  u32.set(
    [
      MAGIC,
      texture === undefined ? VERSION : TEXTURED_VERSION,
      triangles,
      bvh.nodeCount,
      mesh.materials.length,
      (normals ? FLAG_NORMALS : 0) |
        (texture === undefined ? 0 : FLAG_TEXTURE) |
        (surfaceTypes ? FLAG_SURFACE_TYPES : 0),
      bvh.maxDepth,
      atlasSide,
    ],
    0,
  );
  let at = HEADER_WORDS;
  f32.set(new Float32Array(bvh.nodes), at);
  at += bvh.nodeCount * MESH_NODE_FLOATS;
  f32.set(gatherByOrder(bvh.order, mesh.positions, 9), at);
  at += triangles * 9;
  const { normals: sourceNormals } = mesh;
  if (sourceNormals !== undefined) {
    f32.set(gatherByOrder(bvh.order, sourceNormals, 9), at);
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
  at += mesh.materials.length * 6;
  if (surfaceTypes) {
    mesh.materials.forEach((material, i) => {
      u32[at + i] = fileSurfaceType(material.surface);
    });
    at += mesh.materials.length;
  }
  if (texture !== undefined) {
    f32.set(gatherByOrder(bvh.order, texture.uvs, 6), at);
    at += triangles * 6;
    mesh.materials.forEach((_, i) => {
      const tile = texture.tiles[i];
      u32.set(
        tile === undefined
          ? [0, 0, 0, 0, 0]
          : [
              tile.x,
              tile.y,
              tile.width,
              tile.height,
              FILE_TILE_TEXTURED | (tile.masked ? FILE_TILE_MASKED : 0),
            ],
        at + i * TILE_WORDS,
      );
    });
    at += mesh.materials.length * TILE_WORDS;
    new Uint8Array(out, at * 4, texture.atlas.length).set(texture.atlas);
  }
  return out;
};

const fail = (reason: string): never => {
  throw new MeshFileError(`Invalid mesh file: ${reason}`);
};

const decodeTexture = (
  buffer: ArrayBuffer,
  wordOffset: number,
  triangles: number,
  materialCount: number,
  atlasSide: number,
): MeshTexture => {
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  const uvs = f32.slice(wordOffset, wordOffset + triangles * 6);
  for (const value of uvs) {
    if (!Number.isFinite(value)) fail("non-finite uv");
  }
  const tableAt = wordOffset + triangles * 6;
  const tiles: (MeshTile | undefined)[] = [];
  for (let m = 0; m < materialCount; m++) {
    const [x = 0, y = 0, width = 0, height = 0, tileFlags = 0] = Array.from(
      u32.subarray(tableAt + m * TILE_WORDS, tableAt + (m + 1) * TILE_WORDS),
    );
    if ((tileFlags & ~(FILE_TILE_TEXTURED | FILE_TILE_MASKED)) !== 0)
      fail("tile flags");
    if ((tileFlags & FILE_TILE_TEXTURED) === 0) {
      if (tileFlags !== 0 || x + y + width + height !== 0) fail("unused tile");
      tiles.push(undefined);
      continue;
    }
    const tile: MeshTile = {
      x,
      y,
      width,
      height,
      masked: (tileFlags & FILE_TILE_MASKED) !== 0,
    };
    if (!meshTileValid(tile, atlasSide)) fail("tile out of range");
    tiles.push(tile);
  }
  const atlasAt = tableAt + materialCount * TILE_WORDS;
  const atlas = new Uint8Array(
    buffer.slice(atlasAt * 4, (atlasAt + atlasSide * atlasSide) * 4),
  );
  return { uvs, atlasSide, atlas, tiles };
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
  const atlasSide = word(7);
  if (magic !== MAGIC) fail("wrong magic");
  if (version !== VERSION && version !== TEXTURED_VERSION) {
    fail(`unsupported version ${String(version)}`);
  }
  const textured = version === TEXTURED_VERSION;
  if (textured !== ((flags & FLAG_TEXTURE) !== 0)) fail("texture flag");
  if (textured && (atlasSide < 1 || atlasSide > MESH_ATLAS_MAX)) {
    fail("atlas size");
  }
  if (triangles < 1 || triangles >= MAX_COUNT) fail("triangle count");
  if (nodeCount < 1 || nodeCount >= MAX_COUNT) fail("node count");
  if (materialCount < 1 || materialCount >= MAX_COUNT) fail("material count");
  if (depth >= MESH_STACK_DEPTH) fail("tree too deep for the traversal stack");
  const normals = (flags & FLAG_NORMALS) !== 0;
  const surfaceTypes = (flags & FLAG_SURFACE_TYPES) !== 0;
  const expected =
    HEADER_WORDS +
    sectionFloats(
      triangles,
      nodeCount,
      materialCount,
      normals,
      surfaceTypes,
      textured ? atlasSide : 0,
    );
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
  at += materialCount * 6;
  const surfaces = surfaceTypes
    ? u32.subarray(at, at + materialCount)
    : undefined;
  if (surfaces !== undefined) {
    for (const surface of surfaces) {
      if (
        surface !== 0 &&
        surface !== FILE_SURFACE_WATER &&
        surface !== FILE_SURFACE_MIRROR
      ) {
        fail("surface type");
      }
    }
    at += materialCount;
  }
  const texture = textured
    ? decodeTexture(buffer, at, triangles, materialCount, atlasSide)
    : undefined;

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
    ...(surfaces?.[i] === FILE_SURFACE_WATER
      ? { surface: "water" as const }
      : surfaces?.[i] === FILE_SURFACE_MIRROR
        ? { surface: "mirror" as const }
        : {}),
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
  materials.forEach((material, i) => {
    const { emission } = material;
    if (
      "surface" in material &&
      material.surface === "mirror" &&
      (emission.x > 0 || emission.y > 0 || emission.z > 0)
    ) {
      fail(`emissive mirror material ${i}`);
    }
  });
  const mesh: TriangleMesh = {
    positions,
    ...(normalData ? { normals: normalData } : {}),
    materialIds,
    materials,
    ...(texture ? { texture } : {}),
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
