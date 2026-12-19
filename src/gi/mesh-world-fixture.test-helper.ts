import { vec3 } from "@/gi/math";
import type { SceneMesh, TriangleMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import type { InstanceTransform, MeshInstance } from "@/gi/mesh-world";
import { makeMeshWorld } from "@/gi/mesh-world";

const GREY = { albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) };

export const makeRandom = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

export const randomMesh = (count: number, seed: number): SceneMesh => {
  const random = makeRandom(seed);
  const positions = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) {
    const centre = [0, 1, 2].map(() => random() * 2 - 1);
    for (let corner = 0; corner < 3; corner++) {
      for (let axis = 0; axis < 3; axis++) {
        positions[t * 9 + corner * 3 + axis] =
          (centre[axis] ?? 0) + (random() - 0.5) * 0.4;
      }
    }
  }
  const mesh: TriangleMesh = {
    positions,
    materialIds: new Uint32Array(count),
    materials: [GREY],
  };
  return makeSceneMesh(mesh);
};

export type Vec = [number, number, number];

// Written apart from `rotationRows`: axis-angle to matrix, then applied with plain loops.
export const axisAngle = (
  axis: Vec,
  angle: number,
): { quaternion: InstanceTransform["rotation"]; matrix: Vec[] } => {
  const norm = Math.hypot(...axis);
  const x = axis[0] / norm;
  const y = axis[1] / norm;
  const z = axis[2] / norm;
  const s = Math.sin(angle / 2);
  const c = Math.cos(angle / 2);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const k = 1 - cosA;
  return {
    quaternion: [x * s, y * s, z * s, c],
    matrix: [
      [cosA + x * x * k, x * y * k - z * sinA, x * z * k + y * sinA],
      [y * x * k + z * sinA, cosA + y * y * k, y * z * k - x * sinA],
      [z * x * k - y * sinA, z * y * k + x * sinA, cosA + z * z * k],
    ],
  };
};

export const SCALES = [0.5, 1, 2, 3.25];

export const placements = (count: number, seed: number) => {
  const random = makeRandom(seed);
  return Array.from({ length: count }, (_, i) => {
    const { quaternion, matrix } = axisAngle(
      [random() - 0.5, random() - 0.5, random() - 0.5 + 0.1],
      random() * Math.PI * 2,
    );
    const scale = SCALES[i % SCALES.length] ?? 1;
    const translation = vec3(
      random() * 24 - 12,
      random() * 24 - 12,
      random() * 24 - 12,
    );
    const instance: MeshInstance = {
      prototypeId: i % 2,
      transform: { translation, rotation: quaternion, scale },
    };
    return { instance, matrix, scale, translation };
  });
};

export type Expanded = {
  instance: number;
  triangle: number;
  vertices: [Vec, Vec, Vec];
};

export const applyRows = (
  matrix: Vec[],
  local: Vec,
  scale: number,
  offset: Vec,
): Vec => {
  const row = (axis: number): number =>
    scale *
      (matrix[axis] ?? [0, 0, 0]).reduce(
        (sum, value, k) => sum + value * (local[k] ?? 0),
        0,
      ) +
    (offset[axis] ?? 0);
  return [row(0), row(1), row(2)];
};

export const expand = (
  prototypes: readonly SceneMesh[],
  placed: ReturnType<typeof placements>,
): Expanded[] =>
  placed.flatMap(({ instance, matrix, scale, translation }, id) => {
    const prototype = prototypes[instance.prototypeId];
    if (prototype === undefined) throw new RangeError("No prototype");
    const offset: Vec = [translation.x, translation.y, translation.z];
    const triangles: Expanded[] = [];
    prototype.bvh.order.forEach((source, triangle) => {
      const corner = (k: number): Vec => {
        const at = source * 9 + k * 3;
        const p = prototype.mesh.positions;
        return applyRows(
          matrix,
          [p[at] ?? 0, p[at + 1] ?? 0, p[at + 2] ?? 0],
          scale,
          offset,
        );
      };
      triangles.push({
        instance: id,
        triangle,
        vertices: [corner(0), corner(1), corner(2)],
      });
    });
    return triangles;
  });

export const sub = (a: Vec, b: Vec): Vec => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: Vec, b: Vec): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const bruteForce = (
  expanded: readonly Expanded[],
  ro: Vec,
  rd: Vec,
  tMax: number,
): { instance: number; triangle: number; t: number } | undefined => {
  let best: { instance: number; triangle: number; t: number } | undefined;
  for (const { instance, triangle, vertices } of expanded) {
    const [p0, p1, p2] = vertices;
    const e1 = sub(p1, p0);
    const e2 = sub(p2, p0);
    const pv = cross(rd, e2);
    const det = dot(e1, pv);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(ro, p0);
    const u = dot(s, pv) / det;
    const q = cross(s, e1);
    const v = dot(rd, q) / det;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const t = dot(e2, q) / det;
    if (t > 1e-4 && t < (best?.t ?? tMax)) best = { instance, triangle, t };
  }
  return best;
};

export const fixturePrototypes = (): SceneMesh[] => [
  randomMesh(150, 3),
  randomMesh(90, 8),
];

export const fixtureWorld = () => {
  const prototypes = fixturePrototypes();
  const placed = placements(14, 21);
  const world = makeMeshWorld(
    prototypes,
    placed.map(({ instance }) => instance),
  );
  return { prototypes, world, expanded: expand(prototypes, placed) };
};

export const fixtureRays = (count: number): { ro: Vec; rd: Vec }[] => {
  const random = makeRandom(77);
  return Array.from({ length: count }, () => {
    const ro: Vec = [
      random() * 40 - 20,
      random() * 40 - 20,
      random() * 40 - 20,
    ];
    const target: Vec = [
      random() * 20 - 10,
      random() * 20 - 10,
      random() * 20 - 10,
    ];
    const delta = sub(target, ro);
    const length = Math.hypot(...delta);
    return {
      ro,
      rd: [delta[0] / length, delta[1] / length, delta[2] / length],
    };
  });
};
