import { describe, expect, it } from "vitest";

import { add, normalize, scale, vec3 } from "@/gi/math";
import type { SceneMesh, TriangleMesh } from "@/gi/mesh";
import {
  buildBvh,
  makeSceneMesh,
  MAX_LEAF_TRIANGLES,
  MESH_NODE_FLOATS,
  MESH_STACK_DEPTH,
} from "@/gi/mesh";
import { meshLayout, octEncode, packMeshRegion } from "@/gi/mesh-pack";
import { icosphere } from "@/gi/mesh-shapes";
import {
  orderedPositions,
  traceMeshClosest,
  traceMeshOccluded,
} from "@/gi/mesh-trace";

const GREY = { albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) };

const makeRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const meshOf = (positions: number[] | Float32Array): TriangleMesh => {
  const array = Float32Array.from(positions);
  return {
    positions: array,
    materialIds: new Uint32Array(array.length / 9),
    materials: [GREY],
  };
};

const randomTriangles = (count: number, seed: number): TriangleMesh => {
  const random = makeRandom(seed);
  const positions = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) {
    const cx = random() * 10;
    const cy = random() * 10;
    const cz = random() * 10;
    for (let v = 0; v < 3; v++) {
      positions[t * 9 + v * 3] = cx + (random() - 0.5) * 0.6;
      positions[t * 9 + v * 3 + 1] = cy + (random() - 0.5) * 0.6;
      positions[t * 9 + v * 3 + 2] = cz + (random() - 0.5) * 0.6;
    }
  }
  return meshOf(positions);
};

const bruteForce = (
  mesh: TriangleMesh,
  ro: { x: number; y: number; z: number },
  rd: { x: number; y: number; z: number },
  tMax: number,
): { index: number; t: number } | undefined => {
  let best: { index: number; t: number } | undefined;
  for (let i = 0; i < mesh.materialIds.length; i++) {
    const p = mesh.positions;
    const b = i * 9;
    const e1 = [0, 1, 2].map((k) => (p[b + 3 + k] ?? 0) - (p[b + k] ?? 0));
    const e2 = [0, 1, 2].map((k) => (p[b + 6 + k] ?? 0) - (p[b + k] ?? 0));
    const pv = [
      rd.y * (e2[2] ?? 0) - rd.z * (e2[1] ?? 0),
      rd.z * (e2[0] ?? 0) - rd.x * (e2[2] ?? 0),
      rd.x * (e2[1] ?? 0) - rd.y * (e2[0] ?? 0),
    ];
    const det =
      (e1[0] ?? 0) * (pv[0] ?? 0) +
      (e1[1] ?? 0) * (pv[1] ?? 0) +
      (e1[2] ?? 0) * (pv[2] ?? 0);
    if (Math.abs(det) < 1e-12) continue;
    const s = [
      ro.x - (p[b] ?? 0),
      ro.y - (p[b + 1] ?? 0),
      ro.z - (p[b + 2] ?? 0),
    ];
    const u =
      ((s[0] ?? 0) * (pv[0] ?? 0) +
        (s[1] ?? 0) * (pv[1] ?? 0) +
        (s[2] ?? 0) * (pv[2] ?? 0)) /
      det;
    if (u < 0 || u > 1) continue;
    const q = [
      (s[1] ?? 0) * (e1[2] ?? 0) - (s[2] ?? 0) * (e1[1] ?? 0),
      (s[2] ?? 0) * (e1[0] ?? 0) - (s[0] ?? 0) * (e1[2] ?? 0),
      (s[0] ?? 0) * (e1[1] ?? 0) - (s[1] ?? 0) * (e1[0] ?? 0),
    ];
    const v =
      (rd.x * (q[0] ?? 0) + rd.y * (q[1] ?? 0) + rd.z * (q[2] ?? 0)) / det;
    if (v < 0 || u + v > 1) continue;
    const t =
      ((e2[0] ?? 0) * (q[0] ?? 0) +
        (e2[1] ?? 0) * (q[1] ?? 0) +
        (e2[2] ?? 0) * (q[2] ?? 0)) /
      det;
    if (t > 1e-4 && t < (best?.t ?? tMax)) best = { index: i, t };
  }
  return best;
};

const randomRay = (random: () => number) => ({
  ro: vec3(random() * 12 - 1, random() * 12 - 1, random() * 12 - 1),
  rd: normalize(vec3(random() - 0.5, random() - 0.5, random() - 0.5)),
});

describe("buildBvh", () => {
  it("makes a single triangle a root leaf", () => {
    const bvh = buildBvh(meshOf([0, 0, 0, 1, 0, 0, 0, 1, 0]));
    const words = new Float32Array(bvh.nodes);
    expect(bvh.nodeCount).toBe(1);
    expect(words[7]).toBe(1);
  });

  it("rejects an empty mesh and a non-finite position", () => {
    expect(() => buildBvh(meshOf([]))).toThrow();
    expect(() =>
      buildBvh(meshOf([0, 0, 0, 1, 0, 0, 0, Number.NaN, 0])),
    ).toThrow(/non-finite/);
  });

  it("covers every triangle once, within the leaf and depth limits", () => {
    const mesh = randomTriangles(5000, 7);
    const bvh = buildBvh(mesh);
    expect([...bvh.order].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 5000 }, (_, i) => i),
    );
    const words = new Float32Array(bvh.nodes);
    let covered = 0;
    for (let n = 0; n < bvh.nodeCount; n++) {
      const count = words[n * MESH_NODE_FLOATS + 7] ?? 0;
      expect(count).toBeLessThanOrEqual(MAX_LEAF_TRIANGLES);
      covered += count;
    }
    expect(covered).toBe(5000);
    expect(bvh.maxDepth).toBeLessThan(MESH_STACK_DEPTH);
  });

  it("splits triangles that share one centroid by index", () => {
    const positions: number[] = [];
    for (let i = 0; i < 200; i++) positions.push(0, 0, 0, 1, 0, 0, 0, 1, 0);
    const bvh = buildBvh(meshOf(positions));
    expect(bvh.maxDepth).toBeLessThan(MESH_STACK_DEPTH);
    expect(new Set(bvh.order).size).toBe(200);
  });
});

describe("the CPU mirror against a brute-force sweep", () => {
  const mesh = randomTriangles(3000, 11);
  const sceneMesh = makeSceneMesh(mesh);

  it("finds the same closest hit on random rays", () => {
    const random = makeRandom(99);
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const { ro, rd } = randomRay(random);
      const expected = bruteForce(mesh, ro, rd, 1e20);
      const actual = traceMeshClosest(sceneMesh, ro, rd);
      expect(actual === undefined).toBe(expected === undefined);
      if (expected !== undefined && actual !== undefined) {
        hits++;
        expect(actual.t).toBeCloseTo(expected.t, 6);
        expect(sceneMesh.bvh.order[actual.triangle]).toBe(expected.index);
      }
    }
    expect(hits).toBeGreaterThan(20);
  });

  it("reports occlusion exactly where a hit lies inside the segment", () => {
    const random = makeRandom(5);
    for (let i = 0; i < 400; i++) {
      const { ro, rd } = randomRay(random);
      const tMax = random() * 12;
      const expected = bruteForce(mesh, ro, rd, tMax) !== undefined;
      expect(traceMeshOccluded(sceneMesh, ro, rd, tMax)).toBe(expected);
    }
  });

  it("stops a segment just short of the surface and passes it just beyond", () => {
    const single = makeSceneMesh(meshOf([0, 0, 2, 4, 0, 2, 0, 4, 2]));
    const ro = vec3(1, 1, 0);
    const rd = vec3(0, 0, 1);
    expect(traceMeshOccluded(single, ro, rd, 2 - 1e-3)).toBe(false);
    expect(traceMeshOccluded(single, ro, rd, 2 + 1e-3)).toBe(true);
    expect(traceMeshClosest(single, ro, vec3(0, 0, -1))).toBeUndefined();
    expect(
      traceMeshClosest(single, vec3(1, 1, 4), vec3(0, 0, -1))?.t,
    ).toBeCloseTo(2);
  });
});

describe("a closed mesh", () => {
  it("lets no ray aimed inside it through a shared edge", () => {
    const mesh = icosphere(vec3(0, 0, 0), 1, 4, GREY);
    const sphere = makeSceneMesh(mesh);
    const corner = (i: number) =>
      vec3(
        mesh.positions[i * 3] ?? 0,
        mesh.positions[i * 3 + 1] ?? 0,
        mesh.positions[i * 3 + 2] ?? 0,
      );
    const distanceToCentre = 4;
    let misses = 0;
    for (let t = 0; t < mesh.materialIds.length; t++) {
      for (let side = 0; side < 3; side++) {
        const a = corner(t * 3 + side);
        const b = corner(t * 3 + ((side + 1) % 3));
        const out = normalize(add(a, b));
        const origin = scale(out, distanceToCentre);
        const inward = scale(out, -1);
        // Ending at the centre keeps the far side from catching a ray the near side let through.
        const hit = traceMeshClosest(sphere, origin, inward, distanceToCentre);
        if (hit === undefined) misses++;
      }
    }
    expect(misses).toBe(0);
  });
});

describe("a mesh of 10^6 triangles", () => {
  it("builds, reports its build time and traces known surfaces", () => {
    const side = 1000;
    const positions = new Float32Array(side * side * 9);
    let o = 0;
    for (let gx = 0; gx < side; gx++) {
      for (let gz = 0; gz < side; gz++) {
        positions.set([gx, 0, gz, gx + 0.9, 0, gz, gx, 0, gz + 0.9], o);
        o += 9;
      }
    }
    const started = performance.now();
    const sceneMesh = makeSceneMesh(meshOf(positions));
    const buildMs = performance.now() - started;
    console.info(
      `[mesh] 10^6 triangles: BVH built in ${buildMs.toFixed(0)} ms`,
    );
    expect(sceneMesh.bvh.maxDepth).toBeLessThan(MESH_STACK_DEPTH);
    for (const [gx, gz] of [
      [0, 0],
      [123, 876],
      [999, 999],
      [500, 1],
    ] as const) {
      const hit = traceMeshClosest(
        sceneMesh,
        vec3(gx + 0.2, 5, gz + 0.2),
        vec3(0, -1, 0),
      );
      expect(hit?.t).toBeCloseTo(5, 5);
      expect(
        traceMeshClosest(
          sceneMesh,
          vec3(gx + 0.8, 5, gz + 0.8),
          vec3(0, -1, 0),
        ),
      ).toBeUndefined();
    }
  }, 120_000);
});

describe("packMeshRegion", () => {
  const mesh: TriangleMesh = {
    positions: Float32Array.from([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5, 6, 5, 5, 5, 6, 5,
    ]),
    normals: Float32Array.from([
      0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    ]),
    materialIds: Uint32Array.from([0, 1]),
    materials: [GREY, { albedo: vec3(1, 0, 0), emission: vec3(2, 3, 4) }],
  };
  const sceneMesh: SceneMesh = makeSceneMesh(mesh);

  it("lays the header, nodes and materials out as the header says", () => {
    const start = 9;
    const packed = packMeshRegion(sceneMesh, start);
    const out = packed.clusterRecords;
    const layout = meshLayout(sceneMesh, start);
    expect(out.length).toBe((layout.end - start) * 8);
    expect([out[0], out[1], out[2], out[3]]).toEqual([
      layout.nodes,
      3,
      layout.materials,
      1,
    ]);
    const material1 = (layout.materials - start + 1) * 8;
    expect([out[material1], out[material1 + 4], out[material1 + 6]]).toEqual([
      1, 2, 4,
    ]);
    const ordered = orderedPositions(sceneMesh);
    const { positions } = packed;
    expect(positions.length).toBe(sceneMesh.bvh.order.length * 10);
    expect(Array.from(positions.subarray(0, 9))).toEqual(
      Array.from(ordered.subarray(0, 9)),
    );
    expect(positions[9]).toBe(
      sceneMesh.mesh.materialIds[sceneMesh.bvh.order[0] ?? 0],
    );
    expect(packed.shading.length).toBe(sceneMesh.bvh.order.length * 6);
    const { normals } = sceneMesh.mesh;
    sceneMesh.bvh.order.forEach((source, i) => {
      for (let k = 0; k < 3; k++) {
        const at = source * 9 + k * 3;
        const [u, v] = octEncode(
          normals?.[at] ?? 0,
          normals?.[at + 1] ?? 0,
          normals?.[at + 2] ?? 0,
        );
        expect([
          packed.shading[i * 6 + k * 2],
          packed.shading[i * 6 + k * 2 + 1],
        ]).toEqual([u, v]);
      }
    });
  });

  it("round-trips a unit normal through the octahedral coordinates", () => {
    for (const n of [
      vec3(0, 0, 1),
      vec3(0, 0, -1),
      vec3(1, 0, 0),
      normalize(vec3(1, -2, 3)),
      normalize(vec3(-1, 1, -1)),
    ]) {
      const [u, v] = octEncode(n.x, n.y, n.z);
      let x = u;
      let y = v;
      const z = 1 - Math.abs(u) - Math.abs(v);
      let zz = z;
      if (z < 0) {
        x = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
        y = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
        zz = z;
      }
      const length = Math.hypot(x, y, zz);
      expect(x / length).toBeCloseTo(n.x, 5);
      expect(y / length).toBeCloseTo(n.y, 5);
      expect(zz / length).toBeCloseTo(n.z, 5);
    }
  });
});
