import { describe, expect, it } from "vitest";

import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import { composeScene } from "@/gi/shaders/scene-source";

describe("composeScene", () => {
  it("leaves the scene source untouched without a mesh", () => {
    expect(composeScene(false)).toBe(sceneWgsl);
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
    expect(composeScene(false, false, true)).toBe(sceneWgsl);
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

  it("carries the medium only when asked, with every hook in place once", () => {
    for (const mesh of [false, true]) {
      const vacuum = composeScene(mesh);
      expect(vacuum).not.toContain("mediumSurfacePathRadiance");
      expect(vacuum).not.toContain("mediumSegmentTransmittance");
      const medium = composeScene(mesh, false, false, false, false, true);
      expect(medium.split("mediumSurfacePathRadiance(")).toHaveLength(4);
      expect(
        medium.split(" * mediumSegmentTransmittance(x, wi, dist2)"),
      ).toHaveLength(3);
      expect(medium).toContain("fn mediumPathRadiance(");
      expect(medium).toContain("fn mediumOn()");
      expect(medium).not.toMatch(/MEDIUM:(direct|gi|path|camera)/);
    }
  });

  it("counts BVH node reads in both mesh traversals only when asked", () => {
    expect(composeScene(true)).not.toContain("nodeVisits");
    const counted = composeScene(true, false, false, true);
    expect(counted.match(/nodeVisits = nodeVisits \+ 1u;/g)).toHaveLength(4);
    expect(counted.match(/var<private> nodeVisits: u32;/g)).toHaveLength(1);
    expect(composeScene(false, false, false, true)).toBe(sceneWgsl);
  });
});
