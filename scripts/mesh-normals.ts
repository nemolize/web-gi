import type { Vec3 } from "@/gi/math";
import {
  add,
  cross,
  degToRad,
  dot,
  length,
  normalize,
  scale,
  sub,
  vec3,
} from "@/gi/math";

const pointAt = (data: Float32Array, corner: number): Vec3 => {
  const at = corner * 3;
  return vec3(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0);
};

const pointKey = ({ x, y, z }: Vec3): string =>
  `${String(x)},${String(y)},${String(z)}`;

const edgeKey = (a: string, b: string): string =>
  a < b ? `${a}/${b}` : `${b}/${a}`;

export const cornersOf = (
  positions: Float32Array,
  triangle: number,
): [Vec3, Vec3, Vec3] => {
  const first = triangle * 3;
  return [
    pointAt(positions, first),
    pointAt(positions, first + 1),
    pointAt(positions, first + 2),
  ];
};

const faceNormal = ([a, b, c]: [Vec3, Vec3, Vec3]): Vec3 =>
  normalize(cross(sub(b, a), sub(c, a)));

/** Triangle indices select the faces that may share normals across an edge. */
export const normalsByAngle = (
  positions: Float32Array,
  selected: readonly number[],
  degrees = 30,
): Float32Array => {
  const faces = selected.map((triangle) => {
    const corners = cornersOf(positions, triangle);
    return { triangle, corners, normal: faceNormal(corners) };
  });
  const parents = new Int32Array(faces.length * 3).map((_, i) => i);
  const root = (start: number): number => {
    let i = start;
    while (parents[i] !== i) {
      const next = parents[i] ?? i;
      parents[i] = parents[next] ?? next;
      i = next;
    }
    return i;
  };
  const edges = new Map<
    string,
    { readonly selectedCorners: [number, number][]; incidentFaces: number }
  >();
  faces.forEach(({ corners, normal }, face) => {
    if (dot(normal, normal) === 0) return;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const a = pointKey(corners[i] ?? corners[0]);
      const b = pointKey(corners[j] ?? corners[0]);
      const [first, second] = a < b ? [i, j] : [j, i];
      const key = edgeKey(a, b);
      const edge = edges.get(key) ?? { selectedCorners: [], incidentFaces: 0 };
      edge.selectedCorners.push([face * 3 + first, face * 3 + second]);
      edges.set(key, edge);
    }
  });
  const normals = new Float32Array(positions.length);
  for (let triangle = 0; triangle < positions.length / 9; triangle++) {
    const corners = cornersOf(positions, triangle);
    const { x, y, z } = faceNormal(corners);
    normals.set([x, y, z, x, y, z, x, y, z], triangle * 9);
    if (edges.size > 0) {
      const [a, b, c] = [
        pointKey(corners[0]),
        pointKey(corners[1]),
        pointKey(corners[2]),
      ];
      const keys = new Set([edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)]);
      for (const key of keys) {
        const edge = edges.get(key);
        if (edge !== undefined) edge.incidentFaces++;
      }
    }
  }

  const minDot = Math.cos(degToRad(degrees)) - 4 * Number.EPSILON;
  for (const { selectedCorners, incidentFaces } of edges.values()) {
    const [a, b] = selectedCorners;
    if (incidentFaces !== 2 || a === undefined || b === undefined) continue;
    const left = faces[Math.floor(a[0] / 3)];
    const right = faces[Math.floor(b[0] / 3)];
    if (
      left !== undefined &&
      right !== undefined &&
      dot(left.normal, right.normal) >= minDot
    ) {
      parents[root(a[0])] = root(b[0]);
      parents[root(a[1])] = root(b[1]);
    }
  }

  const sums = new Map<number, Vec3>();
  faces.forEach(({ corners, normal }, face) => {
    corners.forEach((point, i) => {
      const a = sub(corners[(i + 1) % 3] ?? point, point);
      const b = sub(corners[(i + 2) % 3] ?? point, point);
      const weight = Math.atan2(length(cross(a, b)), dot(a, b));
      const key = root(face * 3 + i);
      const contribution = scale(normal, weight);
      const sum = sums.get(key);
      sums.set(key, sum === undefined ? contribution : add(sum, contribution));
    });
  });
  faces.forEach(({ triangle }, face) => {
    for (let i = 0; i < 3; i++) {
      const sum = sums.get(root(face * 3 + i));
      if (sum === undefined || dot(sum, sum) === 0) continue;
      const { x, y, z } = normalize(sum);
      normals.set([x, y, z], triangle * 9 + i * 3);
    }
  });
  return normals;
};
