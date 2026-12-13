import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import rendererSource from "@/gi/renderer.ts?raw";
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
        /addRipple\(&ripples, vec2f\(([^)]*)\), vec2f\(([^)]*)\), phase \* (\d+)\.0 \+ ([\d.]+)/g,
      ),
    ].map((match) => {
      const [kx = NaN, kz = NaN] = (match[1] ?? "").split(",").map(Number);
      const [sx = NaN, sz = NaN] = (match[2] ?? "").split(",").map(Number);
      return {
        kx,
        kz,
        sx,
        sz,
        cycles: Number(match[3]),
        offset: Number(match[4]),
      };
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

    it("matches the derivation in the ADR", () => {
      const golden = (Math.sqrt(5) - 1) / 2;
      const frac = (x: number) => x - Math.floor(x);
      const [xx, xz, zz] = replaced;
      const det = Math.sqrt(xx * zz - xz * xz);
      const scale = Math.sqrt(xx + zz + 2 * det);
      const root = [
        (xx + det) / scale,
        xz / scale,
        (zz + det) / scale,
      ] as const;
      const k0 = Math.hypot(308, 445);
      const k1 = Math.hypot(-592, 393);
      const k2 = Math.hypot(961, -281);
      const edges = [
        k0 * Math.sqrt(k0 / k1),
        Math.sqrt(k0 * k1),
        Math.sqrt(k1 * k2),
        k2 * Math.sqrt(k2 / k1),
      ] as const;
      const heading = Math.atan2(0.82, 0.57);
      const bands = [
        { n: 8, o: 0.5, slope: 0.036 * Math.hypot(0.57, 0.82) },
        { n: 5, o: 0.25, slope: 0.024 * Math.hypot(-0.83, 0.55) },
        { n: 3, o: 0.75, slope: 0.016 * Math.hypot(0.96, -0.28) },
      ];
      let index = 0;
      bands.forEach(({ n, o, slope }, band) => {
        const share = (slope * slope) / 2 / (xx + zz);
        const order = Array.from({ length: n }, (_, j) => j).sort(
          (a, b) => frac((a + 1) * golden) - frac((b + 1) * golden),
        );
        const low = edges[band] ?? NaN;
        const high = edges[band + 1] ?? NaN;
        for (let j = 0; j < n; j++, index++) {
          const k = low * (high / low) ** ((order.indexOf(j) + 0.5) / n);
          const angle = heading + Math.PI * ((j + o) / n - 0.5);
          const gain = 2 * Math.sqrt(share / n);
          const sx =
            gain * (root[0] * Math.cos(angle) + root[1] * Math.sin(angle));
          const sz =
            gain * (root[1] * Math.cos(angle) + root[2] * Math.sin(angle));
          const wave = ripples[index];
          expect(wave?.sx).toBeCloseTo(sx, 5);
          expect(wave?.sz).toBeCloseTo(sz, 5);
          expect(wave?.kx).toBeCloseTo((k * sx) / Math.hypot(sx, sz), 1);
          expect(wave?.kz).toBeCloseTo((k * sz) / Math.hypot(sx, sz), 1);
          expect(wave?.cycles).toBe(Math.round(63 * Math.sqrt(k / k0)));
          expect(wave?.offset).toBeCloseTo(
            2 * Math.PI * frac((index + 1) * golden),
            3,
          );
        }
      });
      expect(index).toBe(ripples.length);
      // Waves sharing a frequency would leave a rough and calm pattern standing.
      expect(new Set(ripples.map(({ cycles }) => cycles)).size).toBe(index);
      // 63 cycles a loop at k0 is the speed of the old three in 16 s.
      const loopMs = /WATER_CYCLE_MS = ([\d_]+);/.exec(rendererSource)?.[1];
      expect(63 / Number(loopMs?.replaceAll("_", ""))).toBe(3 / 16_000);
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
