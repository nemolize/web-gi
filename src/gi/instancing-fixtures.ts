import { vec3 } from "@/gi/math";
import type { SceneScale } from "@/gi/medium";
import type { TriangleMesh } from "@/gi/mesh";
import type { TriangleSink, Vertex } from "@/gi/mesh-shapes";
import { appendQuad, appendStandingBox } from "@/gi/mesh-shapes";
import type { Material } from "@/gi/scene";
import { TOKYO } from "@/gi/sky-model";

export const INSTANCING_FIXTURE_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 14.5,
} as const;

export const INSTANCING_FIXTURE_SCALE: SceneScale = {
  metresPerUnit: 500,
  referenceHeight: 0,
};

export const STREET_TREE_COUNT = 10_000;
export const STREET_TREE_TRIANGLES = 100;
export const VENDING_MACHINE_COUNT = 1_000;
export const VENDING_MACHINE_TRIANGLES = 12;
export const VENDING_EMISSIVE_TRIANGLES = 2;

export const UNIT = 1 / INSTANCING_FIXTURE_SCALE.metresPerUnit;
const GROUND_HALF_SIDE_M = 250;
const GROUND_ID = 0;

export const material = (
  albedo: Vertex,
  emission: Vertex = [0, 0, 0],
): Material => ({
  albedo: vec3(...albedo),
  emission: vec3(...emission),
});

type Placement = {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
};

const appendCopies = (
  sink: TriangleSink,
  prototype: TriangleSink,
  placements: readonly Placement[],
  materialOffset: number,
  normals?: { readonly prototype: readonly number[]; readonly sink: number[] },
): void => {
  for (const { x, z, yaw } of placements) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const { positions } = prototype;
    for (let at = 0; at < positions.length; at += 3) {
      const px = (positions[at] ?? 0) * UNIT;
      const pz = (positions[at + 2] ?? 0) * UNIT;
      sink.positions.push(
        0.5 + x + px * cos + pz * sin,
        (positions[at + 1] ?? 0) * UNIT,
        0.5 + z - px * sin + pz * cos,
      );
    }
    for (const id of prototype.materialIds) {
      sink.materialIds.push(id + materialOffset);
    }
    for (let at = 0; at < (normals?.prototype.length ?? 0); at += 3) {
      const nx = normals?.prototype[at] ?? 0;
      const nz = normals?.prototype[at + 2] ?? 0;
      normals?.sink.push(
        nx * cos + nz * sin,
        normals.prototype[at + 1] ?? 0,
        -nx * sin + nz * cos,
      );
    }
  }
};

export const groundQuad = (sink: TriangleSink): void => {
  const side = GROUND_HALF_SIDE_M * UNIT;
  appendQuad(
    sink,
    GROUND_ID,
    [0.5 - side, 0, 0.5 - side],
    [0.5 - side, 0, 0.5 + side],
    [0.5 + side, 0, 0.5 + side],
    [0.5 + side, 0, 0.5 - side],
  );
};

export const finish = (
  sink: TriangleSink,
  materials: readonly Material[],
  normals?: readonly number[],
): TriangleMesh => ({
  positions: Float32Array.from(sink.positions),
  ...(normals === undefined ? {} : { normals: Float32Array.from(normals) }),
  materialIds: Uint32Array.from(sink.materialIds),
  materials,
});

const BARK_ID = 1;
const TRUNK_SIDES = 10;
const CROWN_SEGMENTS = 8;
const CROWN_LATITUDES = 7;

const CROWN_RADIUS_XZ_M = 2.2;
const CROWN_RADIUS_Y_M = 2.6;
const CROWN_CENTRE_Y_M = 5.5;

export const makeStreetTreePrototype = (): TriangleSink => {
  const sink: TriangleSink = { positions: [], materialIds: [] };
  const trunkRadius = 0.25;
  const trunkHeight = 3;
  for (let side = 0; side < TRUNK_SIDES; side++) {
    const a = (2 * Math.PI * side) / TRUNK_SIDES;
    const b = (2 * Math.PI * (side + 1)) / TRUNK_SIDES;
    appendQuad(
      sink,
      0,
      [trunkRadius * Math.cos(a), 0, trunkRadius * Math.sin(a)],
      [trunkRadius * Math.cos(a), trunkHeight, trunkRadius * Math.sin(a)],
      [trunkRadius * Math.cos(b), trunkHeight, trunkRadius * Math.sin(b)],
      [trunkRadius * Math.cos(b), 0, trunkRadius * Math.sin(b)],
    );
  }
  const centreY = CROWN_CENTRE_Y_M;
  const radiusXZ = CROWN_RADIUS_XZ_M;
  const radiusY = CROWN_RADIUS_Y_M;
  const vertex = (latitude: number, segment: number): Vertex => {
    const polar = (Math.PI * latitude) / (CROWN_LATITUDES - 1);
    const azimuth = (2 * Math.PI * segment) / CROWN_SEGMENTS;
    return [
      radiusXZ * Math.sin(polar) * Math.cos(azimuth),
      centreY + radiusY * Math.cos(polar),
      radiusXZ * Math.sin(polar) * Math.sin(azimuth),
    ];
  };
  const triangle = (a: Vertex, b: Vertex, c: Vertex): void => {
    sink.positions.push(...a, ...b, ...c);
    sink.materialIds.push(1);
  };
  const last = CROWN_LATITUDES - 1;
  for (let segment = 0; segment < CROWN_SEGMENTS; segment++) {
    triangle(vertex(0, 0), vertex(1, segment + 1), vertex(1, segment));
    triangle(
      vertex(last, 0),
      vertex(last - 1, segment),
      vertex(last - 1, segment + 1),
    );
    for (let latitude = 1; latitude < last - 1; latitude++) {
      const a = vertex(latitude, segment);
      const b = vertex(latitude, segment + 1);
      const c = vertex(latitude + 1, segment + 1);
      const d = vertex(latitude + 1, segment);
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  return sink;
};

const STREET_TREE_GRID = 100;
const STREET_TREE_SPACING_M = 5;

const smoothTreeNormals = ({
  positions,
  materialIds,
}: TriangleSink): number[] =>
  positions.flatMap((_, at) => {
    if (at % 3 !== 0) return [];
    const x = positions[at] ?? 0;
    const y = positions[at + 1] ?? 0;
    const z = positions[at + 2] ?? 0;
    const crown = materialIds[Math.floor(at / 9)] === 1;
    const [nx, ny, nz] = crown
      ? [
          x / CROWN_RADIUS_XZ_M ** 2,
          (y - CROWN_CENTRE_Y_M) / CROWN_RADIUS_Y_M ** 2,
          z / CROWN_RADIUS_XZ_M ** 2,
        ]
      : [x, 0, z];
    const length = Math.hypot(nx, ny, nz) || 1;
    return [nx / length, ny / length, nz / length];
  });

export const makeStreetTreesMesh = (): TriangleMesh => {
  const placements: Placement[] = [];
  for (let row = 0; row < STREET_TREE_GRID; row++) {
    for (let column = 0; column < STREET_TREE_GRID; column++) {
      placements.push({
        x: (column - (STREET_TREE_GRID - 1) / 2) * STREET_TREE_SPACING_M * UNIT,
        z: (row - (STREET_TREE_GRID - 1) / 2) * STREET_TREE_SPACING_M * UNIT,
        yaw: ((row * 7 + column * 13) % 8) * (Math.PI / 4),
      });
    }
  }
  const sink: TriangleSink = { positions: [], materialIds: [] };
  groundQuad(sink);
  const normals: number[] = Array.from({ length: 6 }, () => [0, 1, 0]).flat();
  const prototype = makeStreetTreePrototype();
  appendCopies(sink, prototype, placements, BARK_ID, {
    prototype: smoothTreeNormals(prototype),
    sink: normals,
  });
  return finish(
    sink,
    [
      material([0.3, 0.3, 0.3]),
      material([0.25, 0.17, 0.1]),
      material([0.12, 0.3, 0.08]),
    ],
    normals,
  );
};

const VENDING_BODY_ID = 1;
const VENDING_COLUMNS = 25;
const VENDING_ROWS = 40;

export const makeVendingMachinePrototype = (): TriangleSink => {
  const sink: TriangleSink = { positions: [], materialIds: [] };
  const [halfWidth, height, halfDepth] = [0.4, 1.8, 0.35];
  appendStandingBox(
    sink,
    0,
    [-halfWidth, 0, -halfDepth],
    [halfWidth, height, halfDepth],
  );
  const front = halfDepth + 0.01;
  appendQuad(
    sink,
    1,
    [halfWidth - 0.05, 0.3, front],
    [halfWidth - 0.05, 1.6, front],
    [-halfWidth + 0.05, 1.6, front],
    [-halfWidth + 0.05, 0.3, front],
  );
  return sink;
};

export const makeVendingMachinesMesh = (): TriangleMesh => {
  const placements: Placement[] = [];
  for (let row = 0; row < VENDING_ROWS; row++) {
    for (let column = 0; column < VENDING_COLUMNS; column++) {
      placements.push({
        x: (column - (VENDING_COLUMNS - 1) / 2) * 20 * UNIT,
        z: (row - (VENDING_ROWS - 1) / 2) * 12.5 * UNIT,
        yaw: 0,
      });
    }
  }
  const sink: TriangleSink = { positions: [], materialIds: [] };
  groundQuad(sink);
  appendCopies(
    sink,
    makeVendingMachinePrototype(),
    placements,
    VENDING_BODY_ID,
  );
  return finish(sink, [
    material([0.3, 0.3, 0.3]),
    material([0.55, 0.1, 0.08]),
    material([0.1, 0.1, 0.1], [30, 26, 18]),
  ]);
};
