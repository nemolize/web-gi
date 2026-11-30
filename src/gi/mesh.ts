import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";
import type { Material } from "@/gi/scene";

export type TriangleMesh = {
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly materialIds: Uint32Array;
  readonly materials: readonly Material[];
};

export const MESH_NODE_FLOATS = 8;
export const MESH_TRIANGLE_RECORDS = 2;
export const MESH_MATERIAL_RECORDS = 1;
export const MESH_STACK_DEPTH = 32;
export const MAX_LEAF_TRIANGLES = 4;
export const MESH_ID_BASE = 0x20000000;

const SAH_BINS = 16;

export type MeshBvh = {
  /**
   * Per node: `min.xyz, first, max.xyz, count`, integers as floats. `count > 0`
   * is a leaf; else `first` is the left child and `first + 1` the right.
   */
  readonly nodes: ArrayBuffer;
  readonly nodeCount: number;
  readonly order: Uint32Array;
  readonly maxDepth: number;
};

export type SceneMesh = {
  readonly mesh: TriangleMesh;
  readonly bvh: MeshBvh;
  readonly buildMs?: number;
};

export const triangleCount = (mesh: TriangleMesh): number =>
  mesh.materialIds.length;

type Stage = { node: number; start: number; end: number; depth: number };

/**
 * Binned-SAH build. A node that a balanced split could only keep within the
 * stack depth by splitting at the median does so, which bounds depth for any input.
 */
export const buildBvh = (mesh: TriangleMesh): MeshBvh => {
  const count = triangleCount(mesh);
  if (count === 0) throw new Error("A mesh needs at least one triangle");
  const { positions } = mesh;
  const lo = new Float32Array(count * 3);
  const hi = new Float32Array(count * 3);
  const centroid = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) {
    for (let axis = 0; axis < 3; axis++) {
      const a = positions[t * 9 + axis] ?? 0;
      const b = positions[t * 9 + 3 + axis] ?? 0;
      const c = positions[t * 9 + 6 + axis] ?? 0;
      if (!Number.isFinite(a + b + c)) {
        throw new Error(`Triangle ${t} has a non-finite position`);
      }
      lo[t * 3 + axis] = Math.min(a, b, c);
      hi[t * 3 + axis] = Math.max(a, b, c);
      centroid[t * 3 + axis] = (a + b + c) / 3;
    }
  }

  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = i;

  const maxNodes = 2 * count;
  const nodes = new ArrayBuffer(maxNodes * MESH_NODE_FLOATS * 4);
  const f32 = new Float32Array(nodes);
  let nodeCount = 1;
  let maxDepth = 0;

  const binCount = new Uint32Array(SAH_BINS);
  const binLo = new Float32Array(SAH_BINS * 3);
  const binHi = new Float32Array(SAH_BINS * 3);
  const rightArea = new Float64Array(SAH_BINS);
  const rightCount = new Uint32Array(SAH_BINS);

  const area = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
  ): number => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    return dx < 0 ? 0 : 2 * (dx * dy + dy * dz + dz * dx);
  };

  const medianSplit = (start: number, end: number, axis: number): number => {
    const slice = Array.from(order.subarray(start, end));
    slice.sort(
      (p, q) =>
        (centroid[p * 3 + axis] ?? 0) - (centroid[q * 3 + axis] ?? 0) || p - q,
    );
    order.set(slice, start);
    return (start + end) >> 1;
  };

  const stack: Stage[] = [{ node: 0, start: 0, end: count, depth: 0 }];
  for (let stage = stack.pop(); stage !== undefined; stage = stack.pop()) {
    const { node, start, end, depth } = stage;
    maxDepth = Math.max(maxDepth, depth);
    const n = end - start;

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMinZ = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    let cMaxZ = -Infinity;
    for (let i = start; i < end; i++) {
      const t = (order[i] ?? 0) * 3;
      minX = Math.min(minX, lo[t] ?? 0);
      minY = Math.min(minY, lo[t + 1] ?? 0);
      minZ = Math.min(minZ, lo[t + 2] ?? 0);
      maxX = Math.max(maxX, hi[t] ?? 0);
      maxY = Math.max(maxY, hi[t + 1] ?? 0);
      maxZ = Math.max(maxZ, hi[t + 2] ?? 0);
      cMinX = Math.min(cMinX, centroid[t] ?? 0);
      cMinY = Math.min(cMinY, centroid[t + 1] ?? 0);
      cMinZ = Math.min(cMinZ, centroid[t + 2] ?? 0);
      cMaxX = Math.max(cMaxX, centroid[t] ?? 0);
      cMaxY = Math.max(cMaxY, centroid[t + 1] ?? 0);
      cMaxZ = Math.max(cMaxZ, centroid[t + 2] ?? 0);
    }
    const base = node * MESH_NODE_FLOATS;
    f32.set([minX, minY, minZ], base);
    f32.set([maxX, maxY, maxZ], base + 4);

    if (n <= MAX_LEAF_TRIANGLES) {
      f32[base + 3] = start;
      f32[base + 7] = n;
      continue;
    }

    const extent = [cMaxX - cMinX, cMaxY - cMinY, cMaxZ - cMinZ];
    let axis = 0;
    if ((extent[1] ?? 0) > (extent[axis] ?? 0)) axis = 1;
    if ((extent[2] ?? 0) > (extent[axis] ?? 0)) axis = 2;
    const cLo = [cMinX, cMinY, cMinZ][axis] ?? 0;
    const span = extent[axis] ?? 0;

    const balancedDepth = Math.ceil(Math.log2(n / MAX_LEAF_TRIANGLES));
    let mid = -1;
    if (span > 0 && depth + balancedDepth < MESH_STACK_DEPTH - 2) {
      binCount.fill(0);
      binLo.fill(Infinity);
      binHi.fill(-Infinity);
      const scaleToBin = SAH_BINS / span;
      for (let i = start; i < end; i++) {
        const t = (order[i] ?? 0) * 3;
        const bin = Math.min(
          SAH_BINS - 1,
          Math.floor(((centroid[t + axis] ?? 0) - cLo) * scaleToBin),
        );
        binCount[bin] = (binCount[bin] ?? 0) + 1;
        for (let k = 0; k < 3; k++) {
          binLo[bin * 3 + k] = Math.min(
            binLo[bin * 3 + k] ?? 0,
            lo[t + k] ?? 0,
          );
          binHi[bin * 3 + k] = Math.max(
            binHi[bin * 3 + k] ?? 0,
            hi[t + k] ?? 0,
          );
        }
      }
      let aMinX = Infinity;
      let aMinY = Infinity;
      let aMinZ = Infinity;
      let aMaxX = -Infinity;
      let aMaxY = -Infinity;
      let aMaxZ = -Infinity;
      let running = 0;
      for (let b = SAH_BINS - 1; b > 0; b--) {
        running += binCount[b] ?? 0;
        aMinX = Math.min(aMinX, binLo[b * 3] ?? 0);
        aMinY = Math.min(aMinY, binLo[b * 3 + 1] ?? 0);
        aMinZ = Math.min(aMinZ, binLo[b * 3 + 2] ?? 0);
        aMaxX = Math.max(aMaxX, binHi[b * 3] ?? 0);
        aMaxY = Math.max(aMaxY, binHi[b * 3 + 1] ?? 0);
        aMaxZ = Math.max(aMaxZ, binHi[b * 3 + 2] ?? 0);
        rightCount[b] = running;
        rightArea[b] =
          running > 0 ? area(aMinX, aMinY, aMinZ, aMaxX, aMaxY, aMaxZ) : 0;
      }
      aMinX = aMinY = aMinZ = Infinity;
      aMaxX = aMaxY = aMaxZ = -Infinity;
      running = 0;
      let bestCost = Infinity;
      let bestSplit = -1;
      for (let b = 0; b < SAH_BINS - 1; b++) {
        running += binCount[b] ?? 0;
        aMinX = Math.min(aMinX, binLo[b * 3] ?? 0);
        aMinY = Math.min(aMinY, binLo[b * 3 + 1] ?? 0);
        aMinZ = Math.min(aMinZ, binLo[b * 3 + 2] ?? 0);
        aMaxX = Math.max(aMaxX, binHi[b * 3] ?? 0);
        aMaxY = Math.max(aMaxY, binHi[b * 3 + 1] ?? 0);
        aMaxZ = Math.max(aMaxZ, binHi[b * 3 + 2] ?? 0);
        const right = rightCount[b + 1] ?? 0;
        if (running === 0 || right === 0) continue;
        const cost =
          running * area(aMinX, aMinY, aMinZ, aMaxX, aMaxY, aMaxZ) +
          right * (rightArea[b + 1] ?? 0);
        if (cost < bestCost) {
          bestCost = cost;
          bestSplit = b;
        }
      }
      if (bestSplit >= 0) {
        let i = start;
        let j = end - 1;
        while (i <= j) {
          const t = (order[i] ?? 0) * 3;
          const bin = Math.min(
            SAH_BINS - 1,
            Math.floor(((centroid[t + axis] ?? 0) - cLo) * scaleToBin),
          );
          if (bin <= bestSplit) {
            i++;
          } else {
            const swap = order[j] ?? 0;
            order[j] = order[i] ?? 0;
            order[i] = swap;
            j--;
          }
        }
        if (i > start && i < end) mid = i;
      }
    }
    if (mid < 0) mid = medianSplit(start, end, axis);

    const left = nodeCount;
    nodeCount += 2;
    f32[base + 3] = left;
    f32[base + 7] = 0;
    stack.push(
      { node: left + 1, start: mid, end, depth: depth + 1 },
      { node: left, start, end: mid, depth: depth + 1 },
    );
  }

  if (maxDepth >= MESH_STACK_DEPTH) {
    throw new Error(`BVH depth ${maxDepth} exceeds the traversal stack`);
  }
  return {
    nodes: nodes.slice(0, nodeCount * MESH_NODE_FLOATS * 4),
    nodeCount,
    order,
    maxDepth,
  };
};

export const makeSceneMesh = (mesh: TriangleMesh): SceneMesh => {
  const started = performance.now();
  const bvh = buildBvh(mesh);
  return { mesh, bvh, buildMs: performance.now() - started };
};

// ------------------------------------------------------------ CPU mirror

export type MeshHit = {
  readonly triangle: number;
  readonly t: number;
};

/** Mirrors `MESH_EDGE_SLACK` in `scene-mesh.wgsl`. */
const EDGE_SLACK = 1e-5;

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
  { nodes: Float32Array; p: Float32Array }
>();

const mirrorArrays = (sceneMesh: SceneMesh) => {
  let cached = mirrorCache.get(sceneMesh);
  if (cached === undefined) {
    cached = {
      nodes: new Float32Array(sceneMesh.bvh.nodes),
      p: orderedPositions(sceneMesh),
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
  const { nodes, p } = mirrorArrays(sceneMesh);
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
        if (t > 0) {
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

// ------------------------------------------------------------ packing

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

export type MeshLayout = {
  readonly header: number;
  readonly nodes: number;
  readonly triangles: number;
  readonly materials: number;
  readonly end: number;
};

export const meshLayout = (sceneMesh: SceneMesh, start: number): MeshLayout => {
  const header = start;
  const nodes = header + 1;
  const triangles = nodes + sceneMesh.bvh.nodeCount;
  const materials =
    triangles + triangleCount(sceneMesh.mesh) * MESH_TRIANGLE_RECORDS;
  return {
    header,
    nodes,
    triangles,
    materials,
    end: materials + sceneMesh.mesh.materials.length * MESH_MATERIAL_RECORDS,
  };
};

/**
 * Records after the clusters: header (offsets), nodes, triangles, materials.
 * Triangle = `p0.xyz, mat, p1.xyz, n0.u, p2.xyz, n0.v, n1.uv, n2.uv` (oct normals).
 */
export const packMeshRegion = (
  sceneMesh: SceneMesh,
  start: number,
): Float32Array => {
  const layout = meshLayout(sceneMesh, start);
  const out = new Float32Array((layout.end - start) * 8);
  out.set(
    [
      layout.nodes,
      layout.triangles,
      layout.materials,
      sceneMesh.mesh.normals ? 1 : 0,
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
    out[base + 3] = mesh.materialIds[source] ?? 0;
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
    out.set([material.albedo.x, material.albedo.y, material.albedo.z, 0], base);
    out.set(
      [material.emission.x, material.emission.y, material.emission.z, 0],
      base + 4,
    );
  });
  return out;
};

// ------------------------------------------------------------ fixtures

export const icosphere = (
  center: Vec3,
  radius: number,
  subdivisions: number,
  material: Material,
  smoothNormals = false,
): TriangleMesh => {
  const phi = (1 + Math.sqrt(5)) / 2;
  const unit = (x: number, y: number, z: number): Vec3 => {
    const l = Math.hypot(x, y, z);
    return vec3(x / l, y / l, z / l);
  };
  const vertices: Vec3[] = [
    unit(-1, phi, 0),
    unit(1, phi, 0),
    unit(-1, -phi, 0),
    unit(1, -phi, 0),
    unit(0, -1, phi),
    unit(0, 1, phi),
    unit(0, -1, -phi),
    unit(0, 1, -phi),
    unit(phi, 0, -1),
    unit(phi, 0, 1),
    unit(-phi, 0, -1),
    unit(-phi, 0, 1),
  ];
  let faces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let level = 0; level < subdivisions; level++) {
    const midpoints = new Map<string, number>();
    const midpoint = (a: number, b: number): number => {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const known = midpoints.get(key);
      if (known !== undefined) return known;
      const p = vertices[a] ?? vec3(0, 0, 0);
      const q = vertices[b] ?? vec3(0, 0, 0);
      vertices.push(unit(p.x + q.x, p.y + q.y, p.z + q.z));
      midpoints.set(key, vertices.length - 1);
      return vertices.length - 1;
    };
    faces = faces.flatMap(([a, b, c]): [number, number, number][] => {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca],
      ];
    });
  }
  const positions = new Float32Array(faces.length * 9);
  const normals = new Float32Array(faces.length * 9);
  faces.forEach((face, f) => {
    face.forEach((index, k) => {
      const n = vertices[index] ?? vec3(0, 0, 1);
      positions.set(
        [
          center.x + n.x * radius,
          center.y + n.y * radius,
          center.z + n.z * radius,
        ],
        f * 9 + k * 3,
      );
      normals.set([n.x, n.y, n.z], f * 9 + k * 3);
    });
  });
  return {
    positions,
    ...(smoothNormals ? { normals } : {}),
    materialIds: new Uint32Array(faces.length),
    materials: [material],
  };
};
