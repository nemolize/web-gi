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

const wet = (terrain: Terrain, index: number): boolean =>
  terrain.river[index] === 1 || terrain.sea[index] === 1;

export const triangleMaterial = (wetCorners: number, lowest: number): number =>
  wetCorners >= 2 ? WATER_ID : lowest < BEACH_HEIGHT ? SAND_ID : GRASS_ID;

export const terrainToMesh = (terrain: Terrain): CityMesh => {
  const { cells, side, width, depth, heights } = terrain;
  const stepX = width / cells;
  const stepZ = depth / cells;
  const heightAt = (column: number, row: number): number =>
    heights[row * side + column] ?? 0;

  const vertices = new Float32Array(side * side * 3);
  const vertexNormals = new Float32Array(vertices.length);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const left = Math.max(0, column - 1);
      const right = Math.min(cells, column + 1);
      const previous = Math.max(0, row - 1);
      const next = Math.min(cells, row + 1);
      const dx =
        (heightAt(right, row) - heightAt(left, row)) / ((right - left) * stepX);
      const dz =
        (heightAt(column, next) - heightAt(column, previous)) /
        ((next - previous) * stepZ);
      const length = Math.sqrt(dx * dx + 1 + dz * dz);
      const offset = (row * side + column) * 3;
      vertices.set(
        [
          column * stepX - width / 2,
          heightAt(column, row),
          row * stepZ - depth / 2,
        ],
        offset,
      );
      vertexNormals.set([-dx / length, 1 / length, -dz / length], offset);
    }
  }

  const triangleCount = triangleCountFor(cells);
  const positions = new Float32Array(triangleCount * 9);
  const normals = new Float32Array(positions.length);
  const materialIds = new Uint32Array(triangleCount);
  let offset = 0;
  let triangle = 0;
  const emit = (a: number, b: number, c: number): void => {
    let wetCount = 0;
    let lowest = Infinity;
    for (const index of [a, b, c]) {
      positions.set(vertices.subarray(index * 3, index * 3 + 3), offset);
      normals.set(vertexNormals.subarray(index * 3, index * 3 + 3), offset);
      offset += 3;
      if (wet(terrain, index)) wetCount++;
      lowest = Math.min(lowest, heights[index] ?? 0);
    }
    materialIds[triangle++] = triangleMaterial(wetCount, lowest);
  };
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const a = row * side + column;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      emit(a, c, b);
      emit(b, c, d);
    }
  }
  return { positions, normals, materialIds, materials: CITY_MATERIALS };
};

export const generateCity = ({ seed, options }: CityParams): CityMesh =>
  terrainToMesh(generateTerrain(seed, options));
