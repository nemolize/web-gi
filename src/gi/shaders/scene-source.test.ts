import { describe, expect, it } from "vitest";

import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMoonWgsl from "@/gi/shaders/scene-moon.wgsl?raw";
import sceneSkyWgsl from "@/gi/shaders/scene-sky.wgsl?raw";
import { composeScene } from "@/gi/shaders/scene-source";

const PLAIN_SCENE = `${sceneWgsl}\n${sceneSkyWgsl}\n${sceneMoonWgsl}`;

describe("composeScene", () => {
  it("adds nothing but the sky and the moon's disc without a mesh", () => {
    expect(composeScene(false)).toBe(PLAIN_SCENE);
    expect(composeScene(false)).not.toMatch(/traceMesh|MESH_ID_BASE/);
  });

  it("uses the triangle-aware light sampler only with mesh traversal", () => {
    expect(composeScene(false)).not.toContain("sampleLightPoint");
    expect(composeScene(true)).toContain(
      "s.pos = sampleLightPoint(q, vec2f(u1, u2));",
    );
  });

  it("preserves shading normals unless mesh emitter endpoints need geometric normals", () => {
    expect(composeScene(true)).toContain("GEOMETRIC_EMITTER_NORMALS = false");
    expect(composeScene(true, false, true)).toContain(
      "GEOMETRIC_EMITTER_NORMALS = true",
    );
    expect(composeScene(false, false, true)).toBe(PLAIN_SCENE);
  });

  it.each([false, true])(
    "routes all analytic tracers through the sphere BVH with mesh %s",
    (mesh) => {
      const source = composeScene(mesh, true);
      expect(source).not.toContain("i < uni.shapeCount");
      expect(
        source.match(/traceAnalyticShapes\(ro, rd, invRd, best.t, false\)/g),
      ).toHaveLength(2);
      expect(source).toContain(
        "traceAnalyticShapes(ro, rd, invRd, tMax, true)",
      );
      expect(source.includes("traceMeshClosest")).toBe(mesh);
    },
  );

  it("keeps each tracer name once, as the wrapper, and the original under a suffix", () => {
    const source = composeScene(true);
    for (const name of [
      "traceScene",
      "traceScenePrimary",
      "traceOccludedClusters",
    ]) {
      expect(source.split(`fn ${name}(`)).toHaveLength(2);
      expect(source.split(`fn ${name}Analytic(`)).toHaveLength(2);
    }
  });

  it("counts BVH node reads in both mesh traversals only when asked", () => {
    expect(composeScene(true)).not.toContain("nodeVisits");
    const counted = composeScene(true, false, false, true);
    expect(counted.match(/nodeVisits = nodeVisits \+ 1u;/g)).toHaveLength(4);
    expect(counted.match(/var<private> nodeVisits: u32;/g)).toHaveLength(1);
    expect(composeScene(false, false, false, true)).toBe(PLAIN_SCENE);
  });
});
