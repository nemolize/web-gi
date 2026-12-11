import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { buildFurnaceMeshScene } from "@/gi/scene";
import { FLAG_HAS_MESH, FLAG_HAS_WATER } from "@/gi/settings";
import bdptCandidateWgsl from "@/gi/shaders/bdpt-candidate.wgsl?raw";
import bdptResolveWgsl from "@/gi/shaders/bdpt-resolve.wgsl?raw";
import gbufferWgsl from "@/gi/shaders/gbuffer.wgsl?raw";
import referenceWgsl from "@/gi/shaders/reference.wgsl?raw";
import taaWgsl from "@/gi/shaders/taa.wgsl?raw";
import { sceneFlags } from "@/gi/uniforms";

describe("visible water", () => {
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
