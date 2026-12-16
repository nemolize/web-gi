import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";

import {
  assertCityMeshFitsDevice,
  WEBGPU_DEFAULT_BUFFER_LIMITS,
} from "./city-mesh-budget";

const MiB = 1024 * 1024;

const oneTriangle = () =>
  makeSceneMesh({
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    materialIds: Uint32Array.from([0]),
    materials: [{ albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) }],
  });

describe("the city scene device check", () => {
  it("holds a model to the 128 MiB binding the renderer gets by default", () => {
    expect(WEBGPU_DEFAULT_BUFFER_LIMITS.maxStorageBufferBindingSize).toBe(
      128 * MiB,
    );
  });

  it("accepts a model that fits the default limits", () => {
    expect(() => {
      assertCityMeshFitsDevice(oneTriangle());
    }).not.toThrow();
  });

  it("rejects a model that needs more buffer than the device allows", () => {
    expect(() => {
      assertCityMeshFitsDevice(oneTriangle(), {
        maxStorageBufferBindingSize: 1,
        maxBufferSize: 256 * MiB,
      });
    }).toThrow(/GPU buffer; this device allows/);
  });
});
