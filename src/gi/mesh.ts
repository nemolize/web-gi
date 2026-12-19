import type { MeshTexture } from "@/gi/mesh-texture";
import type { Material } from "@/gi/scene";

export type MeshMaterial = Material & {
  /** Visible water shading, or a perfect mirror, for non-emissive mesh surfaces. */
  readonly surface?: "water" | "mirror";
  /** A mirror wall: the camera sees it only from its front. Not stored in model files. */
  readonly cutaway?: boolean;
};

export type TriangleMesh = {
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly materialIds: Uint32Array;
  readonly materials: readonly MeshMaterial[];
  readonly texture?: MeshTexture;
};

export const MESH_NODE_FLOATS = 8;
export const MESH_MATERIAL_RECORDS = 1;
export const MESH_STACK_DEPTH = 32;
export const MAX_LEAF_TRIANGLES = 4;
/** Offsets and counts ride as floats on the GPU, exact below this. */
export const MESH_RECORD_LIMIT = 1 << 24;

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

export const gatherByOrder = (
  order: Uint32Array,
  data: Float32Array,
  stride: number,
): Float32Array => {
  const out = new Float32Array(order.length * stride);
  order.forEach((source, i) => {
    out.set(
      data.subarray(source * stride, source * stride + stride),
      i * stride,
    );
  });
  return out;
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
