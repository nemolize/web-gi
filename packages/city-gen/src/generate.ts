import { triangleCountFor } from "./options";
import { generateTerrain, type Terrain } from "./terrain";
import type { CityMaterial, CityMesh, CityParams } from "./types";

const material = (x: number, y: number, z: number): CityMaterial => ({
  albedo: { x, y, z },
  emission: { x: 0, y: 0, z: 0 },
});

export const GRASS_ID = 0;
export const SAND_ID = 1;
export const WATER_ID = 2;
export const CITY_MATERIALS: readonly CityMaterial[] = [
  material(0.28, 0.42, 0.16),
  material(0.76, 0.68, 0.45),
  material(0.1, 0.28, 0.5),
];

const BEACH_HEIGHT = 0.04;

export const terrainToMesh = (terrain: Terrain): CityMesh => {
  const { cells, side, coastRow, leftBank, rightBank, x, z, heights } = terrain;
  const vertices = new Float32Array(side * side * 3);
  const vertexNormals = new Float32Array(vertices.length);
  const positionDelta = (
    from: number,
    to: number,
  ): [number, number, number] => [
    (x[to] ?? 0) - (x[from] ?? 0),
    (heights[to] ?? 0) - (heights[from] ?? 0),
    (z[to] ?? 0) - (z[from] ?? 0),
  ];
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const i = row * side + column;
      const left = column === 0 ? i : i - 1;
      const right = column === cells ? i : i + 1;
      const previous = row === 0 ? i : i - side;
      const next = row === cells ? i : i + side;
      const [ax, ay, az] = positionDelta(left, right);
      const [bx, by, bz] = positionDelta(previous, next);
      const nx = by * az - bz * ay;
      const ny = bz * ax - bx * az;
      const nz = bx * ay - by * ax;
      const length = Math.hypot(nx, ny, nz);
      const offset = i * 3;
      vertices.set([x[i] ?? 0, heights[i] ?? 0, z[i] ?? 0], offset);
      vertexNormals.set(
        length > 0 ? [nx / length, ny / length, nz / length] : [0, 1, 0],
        offset,
      );
    }
  }

  const triangleCount = triangleCountFor(cells);
  const positions = new Float32Array(triangleCount * 9);
  const normals = new Float32Array(positions.length);
  const materialIds = new Uint32Array(triangleCount);
  const projectedArea = (a: number, b: number, c: number): number => {
    const ax = vertices[a * 3] ?? 0;
    const az = vertices[a * 3 + 2] ?? 0;
    const bx = (vertices[b * 3] ?? 0) - ax;
    const bz = (vertices[b * 3 + 2] ?? 0) - az;
    const cx = (vertices[c * 3] ?? 0) - ax;
    const cz = (vertices[c * 3 + 2] ?? 0) - az;
    return bz * cx - bx * cz;
  };
  let offset = 0;
  let triangle = 0;
  const emit = (a: number, b: number, c: number, water: boolean): void => {
    let lowest = Infinity;
    for (const index of [a, b, c]) {
      positions.set(vertices.subarray(index * 3, index * 3 + 3), offset);
      normals.set(vertexNormals.subarray(index * 3, index * 3 + 3), offset);
      offset += 3;
      lowest = Math.min(lowest, heights[index] ?? 0);
    }
    materialIds[triangle++] = water
      ? WATER_ID
      : lowest < BEACH_HEIGHT
        ? SAND_ID
        : GRASS_ID;
  };
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const a = row * side + column;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      const water =
        row < coastRow || (column >= leftBank && column < rightBank);
      // Fitting the shoreline and banks can make a cell concave.
      if (projectedArea(a, c, b) <= 0 || projectedArea(b, c, d) <= 0) {
        emit(a, d, b, water);
        emit(a, c, d, water);
      } else {
        emit(a, c, b, water);
        emit(b, c, d, water);
      }
    }
  }
  return { positions, normals, materialIds, materials: CITY_MATERIALS };
};

export const generateCity = ({ seed, options }: CityParams): CityMesh =>
  terrainToMesh(generateTerrain(seed, options));
