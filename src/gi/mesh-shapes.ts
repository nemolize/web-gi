import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import type { Material } from "@/gi/scene";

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
