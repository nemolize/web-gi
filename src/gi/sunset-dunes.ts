import { vec3 } from "@/gi/math";
import type { SceneScale } from "@/gi/medium";
import type { TriangleMesh } from "@/gi/mesh";
import { TOKYO } from "@/gi/sky-model";

export const SUNSET_DUNES_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 18.25,
} as const;

export const SUNSET_DUNES_SCALE: SceneScale = {
  metresPerUnit: 50,
  referenceHeight: -0.19,
};

const CELLS = 256;
const SIDE = CELLS + 1;
const STEP = 24 / CELLS;
const MIN_X = -11.5;
const MIN_Z = -20;
const SAND = { albedo: vec3(0.64, 0.38, 0.19), emission: vec3(0, 0, 0) };

const lattice = (x: number, z: number, seed: number): number => {
  const key = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ seed;
  const mixed = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
  const hash = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 0x80000000 - 1;
};

const smooth = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

const noise = (x: number, z: number, seed: number): number => {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const tx = smooth(x - ix);
  const tz = smooth(z - iz);
  return mix(
    mix(lattice(ix, iz, seed), lattice(ix + 1, iz, seed), tx),
    mix(lattice(ix, iz + 1, seed), lattice(ix + 1, iz + 1, seed), tx),
    tz,
  );
};

const fractal = (x: number, z: number, seed: number): number =>
  noise(x, z, seed) +
  0.5 * noise(x * 2, z * 2, seed + 1) +
  0.25 * noise(x * 4, z * 4, seed + 2);

const duneHeight = (x: number, z: number, seed: number): number => {
  const drift = fractal(x * 0.28, z * 0.28, seed);
  const phase = 2.8 * (0.67 * x + 0.74 * z) + 2.3 * drift;
  // A steeper slip face on one side of each wind-aligned ridge.
  const ridge = 0.5 + 0.5 * Math.sin(phase + 0.48 * Math.sin(phase));
  // Keep the first crest below the low viewing angle so the field reads in layers.
  const distance = smooth(Math.min(1, Math.max(0, (1.5 - z) / 8)));
  return (
    -0.19 +
    distance * 0.2 +
    (0.24 + distance * 0.36) * ridge ** 1.6 +
    0.11 * drift
  );
};

export const makeSunsetDunesMesh = (seed = 455): TriangleMesh => {
  const heights = new Float32Array(SIDE * SIDE);
  for (let row = 0; row < SIDE; row++) {
    for (let column = 0; column < SIDE; column++) {
      heights[row * SIDE + column] = duneHeight(
        MIN_X + column * STEP,
        MIN_Z + row * STEP,
        seed,
      );
    }
  }

  const heightAt = (column: number, row: number): number =>
    heights[row * SIDE + column] ?? 0;
  const vertices = new Float32Array(SIDE * SIDE * 3);
  const vertexNormals = new Float32Array(vertices.length);
  for (let row = 0; row < SIDE; row++) {
    for (let column = 0; column < SIDE; column++) {
      const left = Math.max(0, column - 1);
      const right = Math.min(CELLS, column + 1);
      const previousRow = Math.max(0, row - 1);
      const nextRow = Math.min(CELLS, row + 1);
      const dx =
        (heightAt(right, row) - heightAt(left, row)) / ((right - left) * STEP);
      const dz =
        (heightAt(column, nextRow) - heightAt(column, previousRow)) /
        ((nextRow - previousRow) * STEP);
      const length = Math.hypot(dx, 1, dz);
      const offset = (row * SIDE + column) * 3;
      vertices.set(
        [MIN_X + column * STEP, heightAt(column, row), MIN_Z + row * STEP],
        offset,
      );
      vertexNormals.set([-dx / length, 1 / length, -dz / length], offset);
    }
  }

  const triangleCount = 2 * CELLS * CELLS;
  const positions = new Float32Array(triangleCount * 9);
  const normals = new Float32Array(positions.length);
  let offset = 0;
  const emit = (index: number): void => {
    const start = index * 3;
    positions.set(vertices.subarray(start, start + 3), offset);
    normals.set(vertexNormals.subarray(start, start + 3), offset);
    offset += 3;
  };
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const a = row * SIDE + column;
      const b = a + 1;
      const c = a + SIDE;
      const d = c + 1;
      emit(a);
      emit(c);
      emit(b);
      emit(b);
      emit(c);
      emit(d);
    }
  }

  return {
    positions,
    normals,
    materialIds: new Uint32Array(triangleCount),
    materials: [SAND],
  };
};
