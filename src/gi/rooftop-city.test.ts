import { describe, expect, it } from "vitest";

import { makeSceneMesh } from "@/gi/mesh";
import {
  ACCENT_MATERIALS,
  appendBox,
  makeRooftopCityMesh,
  type TriangleSink,
  WALL_MATERIALS,
} from "@/gi/rooftop-city";
import { buildRooftopCityScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  sceneChangePatch,
  sunTimePatch,
} from "@/gi/settings";

const saturation = (v: { x: number; y: number; z: number }): number => {
  const max = Math.max(v.x, v.y, v.z);
  return max === 0 ? 0 : (max - Math.min(v.x, v.y, v.z)) / max;
};
const value = (v: { x: number; y: number; z: number }): number =>
  Math.max(v.x, v.y, v.z);

const triangleArea = (positions: Float32Array, start: number): number => {
  const p = (i: number): number => positions[start + i] ?? 0;
  const ux = p(3) - p(0);
  const uy = p(4) - p(1);
  const uz = p(5) - p(2);
  const vx = p(6) - p(0);
  const vy = p(7) - p(1);
  const vz = p(8) - p(2);
  return (
    0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
  );
};

describe("Rooftop city", () => {
  it("builds a deterministic, finite mesh within the triangle budget", () => {
    const mesh = makeRooftopCityMesh();
    const repeat = makeRooftopCityMesh(519);
    const other = makeRooftopCityMesh(520);

    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(mesh.positions.length).toBe(mesh.materialIds.length * 9);
    expect(mesh.materialIds.length).toBeGreaterThan(10_000);
    expect(mesh.materialIds.length).toBeLessThanOrEqual(100_000);
    expect(mesh.positions).toEqual(repeat.positions);
    expect(mesh.materialIds).toEqual(repeat.materialIds);
    expect(other.positions).not.toEqual(mesh.positions);
  });

  it("faces every box side outward", () => {
    const sink: TriangleSink = { positions: [], materialIds: [] };
    appendBox(sink, 0, [1, 2, 3], [2, 4, 6]);
    const center = [1.5, 3, 4.5];
    expect(sink.materialIds).toHaveLength(10);
    for (let t = 0; t < 10; t++) {
      const p = (i: number): number => sink.positions[t * 9 + i] ?? 0;
      const u = [p(3) - p(0), p(4) - p(1), p(5) - p(2)];
      const v = [p(6) - p(0), p(7) - p(1), p(8) - p(2)];
      const normal = [
        (u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
        (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
        (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
      ];
      const outward = [0, 1, 2].reduce(
        (sum, axis) =>
          sum +
          (normal[axis] ?? 0) *
            ((p(axis) + p(3 + axis) + p(6 + axis)) / 3 - (center[axis] ?? 0)),
        0,
      );
      expect(outward).toBeGreaterThan(0);
    }
  });

  it("keeps white walls the majority and uses every saturated accent", () => {
    for (const seed of [519, 520, 521]) {
      const mesh = makeRooftopCityMesh(seed);
      const accentStart = WALL_MATERIALS.length;
      const streetId = accentStart + ACCENT_MATERIALS.length;
      const area = new Map<number, number>();
      mesh.materialIds.forEach((id, t) => {
        area.set(id, (area.get(id) ?? 0) + triangleArea(mesh.positions, t * 9));
      });

      expect(mesh.materials).toHaveLength(streetId + 1);
      for (const wall of WALL_MATERIALS) {
        expect(saturation(wall.albedo)).toBeLessThanOrEqual(0.15);
        expect(value(wall.albedo)).toBeGreaterThanOrEqual(0.7);
      }
      for (const [index, accent] of ACCENT_MATERIALS.entries()) {
        expect(saturation(accent.albedo)).toBeGreaterThanOrEqual(0.6);
        expect(area.get(accentStart + index) ?? 0).toBeGreaterThan(0);
      }
      let walls = 0;
      let accents = 0;
      area.forEach((total, id) => {
        if (id < accentStart) walls += total;
        else if (id < streetId) accents += total;
      });
      expect(walls).toBeGreaterThan(accents);
      expect(
        mesh.materials.every(
          ({ emission }) => emission.x + emission.y + emission.z === 0,
        ),
      ).toBe(true);
    }
  });

  it("fits the device limits and starts with a high, adjustable sun", () => {
    const scene = buildRooftopCityScene(makeSceneMesh(makeRooftopCityMesh()));
    expect(
      meshSceneFitsDevice(scene, {
        maxStorageBufferBindingSize: 128 * 1024 ** 2,
        maxBufferSize: 256 * 1024 ** 2,
      }),
    ).toBeNull();
    expect(scene.sky.atmosphere).toBeDefined();
    expect(scene.quads).toHaveLength(0);
    expect(scene.sun.elevationDeg).toBeGreaterThanOrEqual(30);

    const selected = {
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("rooftopCity", {
        ...DEFAULT_SETTINGS,
        latitudeDeg: 70,
        sunHour: 3,
      }),
    };
    expect(selected.sunAzimuthDeg).toBeCloseTo(scene.sun.azimuthDeg);
    expect(selected.sunElevationDeg).toBeCloseTo(scene.sun.elevationDeg);
    expect(
      sunTimePatch(selected, { sunHour: 21 }).sunElevationDeg,
    ).not.toBeCloseTo(selected.sunElevationDeg);
  });
});
