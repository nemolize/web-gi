import type { Vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import type { Material } from "@/gi/scene";

const solidCell = (x: number, y: number, z: number): boolean => {
  while (x > 0 || y > 0 || z > 0) {
    const middleAxes =
      Number(x % 3 === 1) + Number(y % 3 === 1) + Number(z % 3 === 1);
    if (middleAxes >= 2) return false;
    x = Math.floor(x / 3);
    y = Math.floor(y / 3);
    z = Math.floor(z / 3);
  }
  return true;
};

const POSITIVE_FACE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
  [1, 1],
  [0, 1],
] as const;
const NEGATIVE_FACE = [
  [0, 0],
  [0, 1],
  [1, 1],
  [0, 0],
  [1, 1],
  [1, 0],
] as const;

export const mengerSponge = (
  center: Vec3,
  size: number,
  subdivisions: 3 | 4,
  material: Material,
  yaw = 0,
): TriangleMesh => {
  const width = 3 ** subdivisions;
  const plane = width * width;
  const solid = new Uint8Array(width * plane);
  const positions: number[] = [];
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const coordinate = (index: number): number => (index / width - 0.5) * size;

  for (let z = 0; z < width; z++) {
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        solid[x + y * width + z * plane] = Number(solidCell(x, y, z));
      }
    }
  }

  const faceAxes = [
    [0, 1, 2],
    [1, 2, 0],
    [2, 0, 1],
  ] as const;
  const strides = [1, width, plane] as const;
  for (let z = 0; z < width; z++) {
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        const index = x + y * width + z * plane;
        if (solid[index] !== 1) continue;
        const cell: [number, number, number] = [x, y, z];
        for (const [axis, u, v] of faceAxes) {
          for (const side of [-1, 1] as const) {
            const adjacent = cell[axis] + side;
            if (
              adjacent >= 0 &&
              adjacent < width &&
              solid[index + side * strides[axis]] === 1
            )
              continue;
            const corner: [number, number, number] = [x, y, z];
            corner[axis] += Number(side > 0);
            for (const [du, dv] of side > 0 ? POSITIVE_FACE : NEGATIVE_FACE) {
              corner[u] = cell[u] + du;
              corner[v] = cell[v] + dv;
              const px = coordinate(corner[0]);
              const py = coordinate(corner[1]);
              const pz = coordinate(corner[2]);
              positions.push(
                center.x + cos * px + sin * pz,
                center.y + py,
                center.z - sin * px + cos * pz,
              );
            }
          }
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    materialIds: new Uint32Array(positions.length / 9),
    materials: [material],
  };
};
