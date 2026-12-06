import { describe, expect, it } from "vitest";

import { composeRasterGbuffer } from "@/gi/shaders/gbuffer-source";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";

describe("composeRasterGbuffer", () => {
  it("swaps the traced mesh hit for the raster pass's triangle", () => {
    const source = composeRasterGbuffer();
    expect(source).toContain("var texRasterTriangle: texture_2d<u32>");
    expect(source).toContain("traceScenePrimaryRastered(");
    expect(source).not.toContain("traceScenePrimary(");
  });

  it("has a mesh-side resolver for it", () => {
    expect(sceneMeshWgsl).toContain("fn traceScenePrimaryRastered(");
  });
});
