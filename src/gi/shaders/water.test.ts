import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { buildFurnaceMeshScene } from "@/gi/scene";
import { FLAG_HAS_MESH, FLAG_HAS_WATER } from "@/gi/settings";
import bdptCandidateWgsl from "@/gi/shaders/bdpt-candidate.wgsl?raw";
import bdptResolveWgsl from "@/gi/shaders/bdpt-resolve.wgsl?raw";
import denoiseTemporalWgsl from "@/gi/shaders/denoise-temporal.wgsl?raw";
import gbufferWgsl from "@/gi/shaders/gbuffer.wgsl?raw";
import referenceWgsl from "@/gi/shaders/reference.wgsl?raw";
import waterWgsl from "@/gi/shaders/scene-water.wgsl?raw";
import taaWgsl from "@/gi/shaders/taa.wgsl?raw";
import { sceneFlags } from "@/gi/uniforms";

describe("visible water", () => {
  it("chooses reflection history by the pixel centre in both temporal passes", () => {
    expect(gbufferWgsl).toContain("primaryRayDir(uni.cam, pixelNdc(pixel))");
    expect(gbufferWgsl).toContain("waterReflectionEnabled(hit)");
    expect(gbufferWgsl).toContain(
      "vec4f(visibleEmission, select(0.0, 1.0, animatedWater))",
    );
    for (const shader of [taaWgsl, denoiseTemporalWgsl]) {
      expect(shader).toContain("textureLoad(texEmission, pixel, 0).w > 0.5");
    }
  });

  it("applies visible water shading to each primary radiance path", () => {
    for (const shader of [gbufferWgsl, referenceWgsl, taaWgsl]) {
      expect(shader).toContain("visibleSurfaceAlbedo(hit,");
      expect(shader).toContain("visibleWaterReflection(hit,");
    }
    expect(bdptResolveWgsl).toContain("visibleWaterReflection(hit, direction)");
    expect(bdptResolveWgsl).toContain(
      "reservoirRadiance + radiance * diffuseWeight + reflection",
    );
  });

  it("shows the sky where a reflection ray runs back into water", () => {
    expect(waterWgsl).toContain("if (reflected.hit && !reflected.water) {");
  });

  it("leaves the ripples unfiltered in Reference mode, which is the ground truth", () => {
    expect(waterWgsl).toMatch(
      /var footprint: mat2x2f;\s*if \(\(uni\.flags & FLAG_REFERENCE\) == 0u\) \{\s*footprint = waterPixelFootprint\(hit, incoming\);\s*\}/,
    );
  });

  describe("ripple spectrum", () => {
    const ripples = [
      ...waterWgsl.matchAll(
        /addRipple\(&ripples, vec2f\(([^)]*)\), vec2f\(([^)]*)\), phase \* (\d+)\.0 \+/g,
      ),
    ].map((match) => {
      const [kx = NaN, kz = NaN] = (match[1] ?? "").split(",").map(Number);
      const [sx = NaN, sz = NaN] = (match[2] ?? "").split(",").map(Number);
      return { kx, kz, sx, sz };
    });
    const covariance = (waves: readonly { sx: number; sz: number }[]) =>
      [
        waves.reduce((sum, { sx }) => sum + (sx * sx) / 2, 0),
        waves.reduce((sum, { sx, sz }) => sum + (sx * sz) / 2, 0),
        waves.reduce((sum, { sz }) => sum + (sz * sz) / 2, 0),
      ] as const;
    const replaced = covariance([
      { sx: 0.036 * 0.57, sz: 0.036 * 0.82 },
      { sx: 0.024 * -0.83, sz: 0.024 * 0.55 },
      { sx: 0.016 * 0.96, sz: 0.016 * -0.28 },
    ]);

    it("keeps the slope covariance of the three waves it replaced", () => {
      expect(ripples).toHaveLength(16);
      covariance(ripples).forEach((value, i) => {
        expect(value).toBeCloseTo(replaced[i] ?? NaN, 6);
      });
    });

    it("leaves no wave strong enough to show as bands of its own", () => {
      const total = replaced[0] + replaced[2];
      for (const { sx, sz } of ripples) {
        expect((sx * sx + sz * sz) / 2 / total).toBeLessThan(0.1);
      }
    });

    it("slopes each wave along its wavevector, as a height field does", () => {
      for (const { kx, kz, sx, sz } of ripples) {
        const sine =
          (kx * sz - kz * sx) / Math.hypot(kx, kz) / Math.hypot(sx, sz);
        expect(Math.abs(sine)).toBeLessThan(0.002);
      }
    });
  });

  it("advertises water only when a mesh material declares it", () => {
    const scene = buildFurnaceMeshScene(vec3(1, 1, 1), vec3(0, 0, 0));
    expect(sceneFlags(scene)).toBe(FLAG_HAS_MESH);
    if (scene.mesh === undefined) throw new Error("Expected the test mesh");
    expect(
      sceneFlags({
        ...scene,
        mesh: {
          ...scene.mesh,
          mesh: {
            ...scene.mesh.mesh,
            materials: [
              {
                albedo: vec3(1, 1, 1),
                emission: vec3(0, 0, 0),
                surface: "water",
              },
            ],
          },
        },
      }),
    ).toBe(FLAG_HAS_MESH | FLAG_HAS_WATER);
  });

  it("uses each BDPT candidate's own camera-visible vertex without retracing in the G-buffer", () => {
    expect(gbufferWgsl).toMatch(
      /if \(\(uni\.flags & FLAG_BDPT\) == 0u\) \{\s*visibleEmission \+= visibleWaterReflection/,
    );
    expect(bdptCandidateWgsl).toContain(
      "visibleDiffuseWeight(surface, direction)",
    );
    expect(bdptCandidateWgsl).toContain(
      "visibleDiffuseWeight((*first).surface, (*first).incoming)",
    );
  });
});
