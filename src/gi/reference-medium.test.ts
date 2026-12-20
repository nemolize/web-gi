import { describe, expect, it } from "vitest";

import { cameraBasis } from "@/gi/camera";
import { vec3 } from "@/gi/math";
import { AEROSOL, AIR, type Fog, FOG_PHASE_G } from "@/gi/medium";
import {
  emissiveRoomScene,
  fogShadowScene,
  fogSunInScatter,
  occluderBlocksSun,
  ROOM_FOG,
  ROOM_RADIANCE,
  roomSingleScatterRadiance,
  shadowCamera,
} from "@/gi/medium-fixtures";
import { buildFurnaceScene, buildScene, withFog } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import { FOG_SCATTER_LIMIT_RANGE } from "@/gi/settings";
import mediumWgsl from "@/gi/shaders/medium.wgsl?raw";
import mediumPathWgsl from "@/gi/shaders/medium-path.wgsl?raw";
import {
  createUniformData,
  MEDIUM_FOG_OFFSET,
  MEDIUM_SCALE_OFFSET,
  writeMedium,
} from "@/gi/uniforms";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const FOG: Fog = { extinctionPerMetre: 0.01, scaleHeightMetres: 150 };

const lanes = (
  scene: Parameters<typeof writeMedium>[1],
  mode: RenderSettings["mode"],
  overrides: Partial<RenderSettings> = {},
) => {
  const view = new DataView(createUniformData());
  writeMedium(view, scene, { ...DEFAULT_SETTINGS, mode, ...overrides });
  const read = (base: number): number[] =>
    [0, 4, 8, 12].map((at) => view.getFloat32(base + at, true));
  return { scale: read(MEDIUM_SCALE_OFFSET), fog: read(MEDIUM_FOG_OFFSET) };
};

describe("fog declaration", () => {
  it("can be declared on a daylight scene and not on any other", () => {
    expect(withFog(buildScene("outdoor"), FOG).fog).toEqual(FOG);
    expect(buildScene("outdoor").fog).toBeUndefined();
    expect(() =>
      withFog(buildFurnaceScene(vec3(1, 1, 1), vec3(1, 1, 1)), FOG),
    ).toThrow(RangeError);
    expect(() =>
      withFog(buildScene("outdoor"), { ...FOG, scaleHeightMetres: -1 }),
    ).toThrow(RangeError);
  });
});

describe("medium uniform lanes", () => {
  const outdoor = buildScene("outdoor");
  const { atmosphere } = outdoor.sky;

  it("carry the scene's scale and fog for Reference PT on a daylight scene", () => {
    const { scale, fog } = lanes(withFog(outdoor, FOG), "reference");
    expect(scale).toEqual([
      atmosphere?.metresPerUnit,
      atmosphere?.referenceHeight,
      1,
      0,
    ]);
    expect(fog[0]).toBeCloseTo(0.01, 9);
    expect(fog[1]).toBe(150);
  });

  it("take the panel's fog over the scene's, from the visibility and layer height", () => {
    const { fog } = lanes(withFog(outdoor, FOG), "reference", {
      fogEnabled: true,
      fogVisibilityMetres: 500,
      fogScaleHeightMetres: 40,
    });
    expect(fog[0]).toBeCloseTo(3.912 / 500, 6);
    expect(fog[1]).toBe(40);
    expect(fog[2]).toBe(DEFAULT_SETTINGS.fogScatterLimit);
  });

  it("carry the panel's scattering limit, and none for the scene's own fog", () => {
    expect(
      lanes(outdoor, "reference", { fogEnabled: true, fogScatterLimit: 16 })
        .fog[2],
    ).toBe(16);
    expect(lanes(withFog(outdoor, FOG), "reference").fog[2]).toBe(0);
  });

  it("ignore the panel's fog while it is off", () => {
    const { fog } = lanes(withFog(outdoor, FOG), "reference", {
      fogEnabled: false,
      fogVisibilityMetres: 500,
    });
    expect(fog[0]).toBeCloseTo(0.01, 9);
  });

  it("switch the medium on without fog for a daylight scene", () => {
    const { scale, fog } = lanes(outdoor, "reference");
    expect(scale[2]).toBe(1);
    expect(fog[0]).toBe(0);
  });

  it("are on in every method but ReSTIR BDPT, and off for a scene that is not daylight", () => {
    for (const [mode, restirMethod] of [
      ["restir", "gi"],
      ["restir", "pt-fallback"],
      ["path-traced", "pt-fallback"],
    ] as const) {
      expect(
        lanes(withFog(outdoor, FOG), mode, { restirMethod }).scale[2],
      ).toBe(1);
    }
    expect(
      lanes(withFog(outdoor, FOG), "restir", { restirMethod: "bdpt" }),
    ).toEqual({ scale: [0, 0, 0, 0], fog: [0, 1, 0, 0] });
    expect(
      lanes(buildFurnaceScene(vec3(1, 1, 1), vec3(1, 1, 1)), "reference")
        .scale[2],
    ).toBe(0);
  });
});

describe("shader coefficients", () => {
  const constant = (name: string): number => wgslConstant(mediumWgsl, name);

  it("equal medium.ts's air and aerosol", () => {
    for (const [name, expected] of [
      ["MEDIUM_AIR_SCATTERING_R", AIR.scattering.x],
      ["MEDIUM_AIR_SCATTERING_G", AIR.scattering.y],
      ["MEDIUM_AIR_SCATTERING_B", AIR.scattering.z],
      ["MEDIUM_AIR_SCALE_HEIGHT", AIR.scaleHeightMetres],
      ["MEDIUM_AEROSOL_SCATTERING", AEROSOL.scattering.x],
      ["MEDIUM_AEROSOL_ABSORPTION", AEROSOL.absorption.x],
      ["MEDIUM_AEROSOL_SCALE_HEIGHT", AEROSOL.scaleHeightMetres],
      ["MEDIUM_FOG_G", FOG_PHASE_G],
    ] as const) {
      expect(constant(name) / expected).toBeCloseTo(1, 9);
    }
    expect(AEROSOL.phase).toEqual({ kind: "henyeyGreenstein", g: 0.8 });
    expect(constant("MEDIUM_AEROSOL_G")).toBe(0.8);
    expect(AEROSOL.scattering.x).toBe(AEROSOL.scattering.z);
    expect(AEROSOL.absorption.x).toBe(AEROSOL.absorption.z);
    expect(AIR.absorption).toEqual(vec3(0, 0, 0));
  });
});

describe("scatter limit", () => {
  it("tops out where the shader's own ceiling does", () => {
    expect(wgslConstant(mediumPathWgsl, "MEDIUM_MAX_EVENTS")).toBe(
      FOG_SCATTER_LIMIT_RANGE.max,
    );
  });

  it("refuses a panel visibility that is not positive instead of writing infinity", () => {
    const { fog } = lanes(buildScene("outdoor"), "reference", {
      fogEnabled: true,
      fogVisibilityMetres: 0,
    });
    expect(Number.isFinite(fog[0])).toBe(true);
  });
});

describe("test fixtures", () => {
  it("make the emissive room's single scattering the wall's radiance when the fog is thin", () => {
    const origin = vec3(0.5, 0.5, 0.5);
    const direction = vec3(0, 0, 1);
    const thin = roomSingleScatterRadiance(origin, direction, {
      ...ROOM_FOG,
      extinctionPerMetre: 1e-3,
    });
    expect(Math.abs(thin / ROOM_RADIANCE - 1)).toBeLessThan(2e-3);
    const thick = roomSingleScatterRadiance(origin, direction, ROOM_FOG);
    expect(thick).toBeGreaterThan(0);
    expect(thick).toBeLessThan(thin);
  });

  it("declare fog in the room and the shadow scene", () => {
    expect(emissiveRoomScene(undefined).fog).toBeUndefined();
    expect(emissiveRoomScene(ROOM_FOG).fog).toEqual(ROOM_FOG);
    expect(fogShadowScene(true).fog).toBeDefined();
  });

  it("shadow part of the view ray and none of the view's own origin", () => {
    const { forward } = cameraBasis(shadowCamera(), 1);
    expect(fogSunInScatter(forward, true)).toBeLessThan(
      fogSunInScatter(forward, false),
    );
    expect(occluderBlocksSun(vec3(0, 0, 0))).toBe(false);
  });
});
