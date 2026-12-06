import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { MESH_NODE_FLOATS } from "@/gi/mesh";
import { MESH_ALPHA_OPAQUE, sampleMeshTexel } from "@/gi/mesh-texture";

export type MeshHit = {
  readonly triangle: number;
  readonly t: number;
};

/** Mirrors `MESH_EDGE_SLACK` in `scene-mesh.wgsl`. */
const EDGE_SLACK = 1e-5;

const barycentric = { u: 0, v: 0 };

const triangleT = (
  p: Float32Array,
  base: number,
  ro: Vec3,
  rd: Vec3,
  tMin: number,
  tMax: number,
): number => {
  const e1x = (p[base + 3] ?? 0) - (p[base] ?? 0);
  const e1y = (p[base + 4] ?? 0) - (p[base + 1] ?? 0);
  const e1z = (p[base + 5] ?? 0) - (p[base + 2] ?? 0);
  const e2x = (p[base + 6] ?? 0) - (p[base] ?? 0);
  const e2y = (p[base + 7] ?? 0) - (p[base + 1] ?? 0);
  const e2z = (p[base + 8] ?? 0) - (p[base + 2] ?? 0);
  const px = rd.y * e2z - rd.z * e2y;
  const py = rd.z * e2x - rd.x * e2z;
  const pz = rd.x * e2y - rd.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const sx = ro.x - (p[base] ?? 0);
  const sy = ro.y - (p[base + 1] ?? 0);
  const sz = ro.z - (p[base + 2] ?? 0);
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < -EDGE_SLACK || u > 1 + EDGE_SLACK) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (rd.x * qx + rd.y * qy + rd.z * qz) * inv;
  if (v < -EDGE_SLACK || u + v > 1 + EDGE_SLACK) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  barycentric.u = u;
  barycentric.v = v;
  return t > tMin && t < tMax ? t : -1;
};

const slabHits = (
  nodes: Float32Array,
  base: number,
  ro: Vec3,
  inv: Vec3,
  tMin: number,
  tMax: number,
): boolean => {
  let enter = tMin;
  let exit = tMax;
  const o = [ro.x, ro.y, ro.z];
  const iv = [inv.x, inv.y, inv.z];
  for (let k = 0; k < 3; k++) {
    const a = ((nodes[base + k] ?? 0) - (o[k] ?? 0)) * (iv[k] ?? 0);
    const b = ((nodes[base + 4 + k] ?? 0) - (o[k] ?? 0)) * (iv[k] ?? 0);
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  return enter <= exit;
};

const safeInverse = (v: number): number =>
  Math.abs(v) < 1e-30 ? (v < 0 ? -1e30 : 1e30) : 1 / v;

export const orderedPositions = (sceneMesh: SceneMesh): Float32Array => {
  const { mesh, bvh } = sceneMesh;
  const out = new Float32Array(bvh.order.length * 9);
  bvh.order.forEach((source, i) => {
    out.set(mesh.positions.subarray(source * 9, source * 9 + 9), i * 9);
  });
  return out;
};

const mirrorCache = new WeakMap<
  SceneMesh,
  { nodes: Float32Array; p: Float32Array; uvs: Float32Array | undefined }
>();

const orderedUvs = (sceneMesh: SceneMesh): Float32Array | undefined => {
  const { texture } = sceneMesh.mesh;
  if (texture === undefined) return undefined;
  const out = new Float32Array(sceneMesh.bvh.order.length * 6);
  sceneMesh.bvh.order.forEach((source, i) => {
    out.set(texture.uvs.subarray(source * 6, source * 6 + 6), i * 6);
  });
  return out;
};

const hole = (
  sceneMesh: SceneMesh,
  uvs: Float32Array | undefined,
  ordered: number,
  u: number,
  v: number,
): boolean => {
  const { texture } = sceneMesh.mesh;
  if (texture === undefined || uvs === undefined) return false;
  const material =
    sceneMesh.mesh.materialIds[sceneMesh.bvh.order[ordered] ?? 0];
  const tile = texture.tiles[material ?? 0];
  if (tile?.masked !== true) return false;
  const w = 1 - u - v;
  const at = ordered * 6;
  const tu =
    w * (uvs[at] ?? 0) + u * (uvs[at + 2] ?? 0) + v * (uvs[at + 4] ?? 0);
  const tv =
    w * (uvs[at + 1] ?? 0) + u * (uvs[at + 3] ?? 0) + v * (uvs[at + 5] ?? 0);
  return sampleMeshTexel(texture, tile, tu, tv).a < MESH_ALPHA_OPAQUE;
};

const mirrorArrays = (sceneMesh: SceneMesh) => {
  let cached = mirrorCache.get(sceneMesh);
  if (cached === undefined) {
    cached = {
      nodes: new Float32Array(sceneMesh.bvh.nodes),
      p: orderedPositions(sceneMesh),
      uvs: orderedUvs(sceneMesh),
    };
    mirrorCache.set(sceneMesh, cached);
  }
  return cached;
};

const walk = (
  sceneMesh: SceneMesh,
  ro: Vec3,
  rd: Vec3,
  tMin: number,
  tMaxStart: number,
  anyHit: boolean,
): MeshHit | undefined => {
  const { nodes, p, uvs } = mirrorArrays(sceneMesh);
  const inv = vec3(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  let best: MeshHit | undefined;
  let tMax = tMaxStart;
  const stack: number[] = [0];
  while (stack.length > 0) {
    const node = stack.pop() ?? 0;
    const base = node * MESH_NODE_FLOATS;
    if (!slabHits(nodes, base, ro, inv, tMin, tMax)) continue;
    const count = nodes[base + 7] ?? 0;
    const first = nodes[base + 3] ?? 0;
    if (count > 0) {
      for (let i = first; i < first + count; i++) {
        const t = triangleT(p, i * 9, ro, rd, tMin, tMax);
        if (t > 0 && !hole(sceneMesh, uvs, i, barycentric.u, barycentric.v)) {
          best = { triangle: i, t };
          tMax = t;
          if (anyHit) return best;
        }
      }
    } else {
      stack.push(first + 1, first);
    }
  }
  return best;
};

export const MESH_RAY_EPS = 1e-4;

export const traceMeshClosest = (
  sceneMesh: SceneMesh,
  ro: Vec3,
  rd: Vec3,
  tMax = 1e20,
): MeshHit | undefined => walk(sceneMesh, ro, rd, MESH_RAY_EPS, tMax, false);

export const traceMeshOccluded = (
  sceneMesh: SceneMesh,
  ro: Vec3,
  rd: Vec3,
  tMax: number,
): boolean => walk(sceneMesh, ro, rd, MESH_RAY_EPS, tMax, true) !== undefined;
