import { gridLayout } from "./layout";
import { DEFAULT_OPTIONS } from "./options";
import { generateTerrain, SEA_LEVEL, type Terrain } from "./terrain";
import type { CityMaterial, CityMesh, CityParams } from "./types";
import { riverLevels } from "./water";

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
  { ...material(0.08, 0.11, 0.095), surface: "water" },
];

const BEACH_HEIGHT = 0.04;

/** Land and river bed, the river surface, then one strip each of sea and sea floor. */
export const meshTriangleCount = ({
  cells,
  coastRow,
  leftBank,
  rightBank,
}: {
  readonly cells: number;
  readonly coastRow: number;
  readonly leftBank: number;
  readonly rightBank: number;
}): number =>
  2 * ((cells + rightBank - leftBank) * (cells - coastRow) + 2 * cells);

export const triangleCountFor = ({
  cells,
  riverWidth,
  width = DEFAULT_OPTIONS.width,
}: {
  readonly cells: number;
  readonly riverWidth: number;
  readonly width?: number;
}): number =>
  meshTriangleCount({ cells, ...gridLayout(cells, riverWidth / width) });

export const terrainToMesh = (terrain: Terrain): CityMesh => {
  const { cells, side, coastRow, leftBank, rightBank, x, z, heights } = terrain;
  const water = side * side;
  const floorEdge = 2 * water;
  const seaEdge = floorEdge + side;
  const vertices = new Float32Array((seaEdge + side) * 3);
  const vertexNormals = new Float32Array(vertices.length);
  const setVertex = (
    index: number,
    px: number,
    py: number,
    pz: number,
    normal: readonly number[] = [0, 1, 0],
  ): void => {
    vertices.set([px, py, pz], index * 3);
    vertexNormals.set(normal, index * 3);
  };
  const positionDelta = (
    from: number,
    to: number,
  ): [number, number, number] => [
    (x[to] ?? 0) - (x[from] ?? 0),
    (heights[to] ?? 0) - (heights[from] ?? 0),
    (z[to] ?? 0) - (z[from] ?? 0),
  ];
  const levels = riverLevels(terrain);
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
      setVertex(
        i,
        x[i] ?? 0,
        heights[i] ?? 0,
        z[i] ?? 0,
        length > 0 ? [nx / length, ny / length, nz / length] : [0, 1, 0],
      );
      // Tilted normals make reflections draw a band where the river meets the sea.
      setVertex(water + i, x[i] ?? 0, levels[row] ?? 0, z[i] ?? 0);
    }
  }
  const offshore = z[0] ?? 0;
  for (let column = 0; column < side; column++) {
    const coast = x[coastRow * side + column] ?? 0;
    setVertex(floorEdge + column, coast, heights[column] ?? 0, offshore);
    setVertex(seaEdge + column, coast, SEA_LEVEL, offshore);
  }

  const triangleCount = meshTriangleCount(terrain);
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
  const emit = (a: number, b: number, c: number, material?: number): void => {
    let lowest = Infinity;
    for (const index of [a, b, c]) {
      positions.set(vertices.subarray(index * 3, index * 3 + 3), offset);
      normals.set(vertexNormals.subarray(index * 3, index * 3 + 3), offset);
      offset += 3;
      lowest = Math.min(lowest, vertices[index * 3 + 1] ?? 0);
    }
    materialIds[triangle++] =
      material ?? (lowest < BEACH_HEIGHT ? SAND_ID : GRASS_ID);
  };
  const quad = (
    a: number,
    b: number,
    c: number,
    d: number,
    material?: number,
  ): void => {
    // Fitting the shoreline and banks can make a cell concave.
    if (projectedArea(a, c, b) <= 0 || projectedArea(b, c, d) <= 0) {
      emit(a, d, b, material);
      emit(a, c, d, material);
    } else {
      emit(a, c, b, material);
      emit(b, c, d, material);
    }
  };
  const coastStart = coastRow * side;
  for (let column = 0; column < cells; column++) {
    const c = coastStart + column;
    const floor = floorEdge + column;
    const sea = seaEdge + column;
    quad(floor, floor + 1, c, c + 1, SAND_ID);
    quad(sea, sea + 1, water + c, water + c + 1, WATER_ID);
  }
  for (let row = coastRow; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const a = row * side + column;
      const c = a + side;
      const river = column >= leftBank && column < rightBank;
      quad(a, a + 1, c, c + 1, river ? SAND_ID : undefined);
      if (river) {
        quad(water + a, water + a + 1, water + c, water + c + 1, WATER_ID);
      }
    }
  }
  return { positions, normals, materialIds, materials: CITY_MATERIALS };
};

export const generateCity = ({ seed, options }: CityParams): CityMesh =>
  terrainToMesh(generateTerrain(seed, options));
