import { describe, expect, it } from "vitest";

import { makeSceneMesh } from "@/gi/mesh";
import { buildSunsetDunesScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  sceneChangePatch,
  sunTimePatch,
} from "@/gi/settings";
import { makeSunsetDunesMesh } from "@/gi/sunset-dunes";

describe("Sunset dunes", () => {
  it("builds a deterministic, upward-facing heightfield for each seed", () => {
    const mesh = makeSunsetDunesMesh();
    const repeat = makeSunsetDunesMesh(455);
    const other = makeSunsetDunesMesh(456);

    expect(mesh.positions.length).toBe(131_072 * 9);
    expect(mesh.materialIds.length).toBe(131_072);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(
      mesh.positions.every((value, i) => value === repeat.positions[i]),
    ).toBe(true);
    expect(
      mesh.positions.some((value, i) => value !== other.positions[i]),
    ).toBe(true);
    const normals = mesh.normals ?? new Float32Array();
    expect(normals.length).toBe(mesh.positions.length);
    expect(
      normals.every(
        (value, i) => Number.isFinite(value) && (i % 3 !== 1 || value > 0),
      ),
    ).toBe(true);

    const positions = mesh.positions;
    for (let i = 0; i < positions.length; i += 9) {
      const ax = positions[i] ?? 0;
      const az = positions[i + 2] ?? 0;
      const bx = positions[i + 3] ?? 0;
      const bz = positions[i + 5] ?? 0;
      const cx = positions[i + 6] ?? 0;
      const cz = positions[i + 8] ?? 0;
      if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) <= 0) {
        throw new Error(`Triangle ${String(i / 9)} does not face up`);
      }
    }
  });

  it("fits the device limits and starts with a low, adjustable sun", () => {
    const scene = buildSunsetDunesScene(makeSceneMesh(makeSunsetDunesMesh()));
    expect(
      meshSceneFitsDevice(scene, {
        maxStorageBufferBindingSize: 128 * 1024 ** 2,
        maxBufferSize: 256 * 1024 ** 2,
      }),
    ).toBeNull();
    expect(scene.sky.atmosphere).toBeDefined();
    expect(scene.quads).toHaveLength(0);
    expect(scene.sun.elevationDeg).toBeGreaterThan(0);
    expect(scene.sun.elevationDeg).toBeLessThan(12);

    const selected = {
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("sunsetDunes", {
        ...DEFAULT_SETTINGS,
        latitudeDeg: 70,
        sunHour: 12,
      }),
    };
    expect(selected.sunAzimuthDeg).toBeCloseTo(scene.sun.azimuthDeg);
    expect(selected.sunElevationDeg).toBeCloseTo(scene.sun.elevationDeg);
    expect(
      sunTimePatch(selected, { sunHour: 12 }).sunElevationDeg,
    ).toBeGreaterThan(60);
  });
});
