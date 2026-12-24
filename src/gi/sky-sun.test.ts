import { describe, expect, it } from "vitest";

import { bdptVertexLimitForScene } from "@/gi/bdpt/pipeline";
import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import {
  buildFurnaceScene,
  buildMeshScene,
  buildScene,
  MIRROR_MATERIAL,
} from "@/gi/scene";
import { FLAG_HAS_GLASS, FLAG_HAS_MIRROR } from "@/gi/settings";
import bdptResolveWgsl from "@/gi/shaders/bdpt-resolve.wgsl?raw";
import bdptSubpathWgsl from "@/gi/shaders/bdpt-subpath.wgsl?raw";
import transportWgsl from "@/gi/shaders/bdpt-transport.wgsl?raw";
import captureWgsl from "@/gi/shaders/capture.wgsl?raw";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import gbufferWgsl from "@/gi/shaders/gbuffer.wgsl?raw";
import referenceWgsl from "@/gi/shaders/reference.wgsl?raw";
import giWgsl from "@/gi/shaders/restir-gi.wgsl?raw";
import kernelWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";
import skyWgsl from "@/gi/shaders/scene-sky.wgsl?raw";
import shadeWgsl from "@/gi/shaders/shade.wgsl?raw";
import { sceneFlags } from "@/gi/uniforms";

const sceneWgsl = `${kernelWgsl}\n${skyWgsl}`;

const allShaders = import.meta.glob<string>("./shaders/*.wgsl", {
  query: "?raw",
  import: "default",
  eager: true,
});

const definitions = (source: string, name: string): number =>
  [...source.matchAll(new RegExp(`fn ${name}\\(`, "g"))].length;

describe("sky and sun in the shaders", () => {
  it("defines the sky gradient once", () => {
    const total = Object.values(allShaders).reduce(
      (count, source) => count + definitions(source, "skyRadiance"),
      0,
    );
    expect(total).toBe(1);
    expect(sceneWgsl).toContain(
      "mix(uni.skyHorizon.xyz, uni.skyZenith.xyz, max(dir.y, 0.0))",
    );
  });

  it("casts the sun's shadow ray through every cluster", () => {
    expect(sceneWgsl).toMatch(
      /fn traceEnvironmentOccluded[\s\S]*?traceOccludedClusters\(ro, rd, T_FAR, uni\.clusterCount\)/,
    );
    expect(sceneWgsl).toMatch(
      /fn traceOccluded\([^)]*\)[\s\S]*?uni\.occluderClusterCount/,
    );
    expect(sceneWgsl).toMatch(/fn bodyDiffuse[\s\S]*?traceEnvironmentOccluded/);
    const body = /fn bodyDiffuse[\s\S]*?\n}\n/.exec(sceneWgsl)?.[0] ?? "";
    expect(body).not.toMatch(/traceOccluded\(/);
  });

  it("gives the sun no light-sample weight: one shadow ray, no reservoir", () => {
    const sun = /fn bodyDiffuse[\s\S]*?\n}\n/.exec(sceneWgsl)?.[0] ?? "";
    expect(sun).toContain("albedo * irradiance * (cosine * INV_PI)");
    expect(sun).not.toMatch(/rand\(|Reservoir|pickLight/);
  });

  it("adds an escaped path's sky after a scatter, and tests the last vertex's ray", () => {
    expect(sceneWgsl).toMatch(
      /if \(!hit\.hit\) \{\s*if \(discVisible && cameraChain\) \{\s*radiance \+= throughput \* primarySkyRadiance\(dir\);\s*\} else if \(discVisible\) \{\s*radiance \+= throughput \* \(skyRadiance\(dir\) \+ sunDiscEnergy\(dir\) \+ moonDiscRadiance\(dir\)\);\s*\} else \{\s*radiance \+= throughput \* skyRadiance\(dir\);/,
    );
    expect(sceneWgsl).toContain("var discVisible = false;");
    expect(sceneWgsl).toContain("var cameraChain = fromCamera;");
    expect(sceneWgsl).toMatch(
      /if \(isMirror\(materialIndex\)\) \{\s*dir = reflect\(incoming, normalize\(normal\)\);\s*discVisible = true;\s*\} else if \(deltaScatter\) \{\s*discVisible = false;/,
    );
    expect(sceneWgsl).toContain("escapeOnly = diffuseBounces >= maxBounces;");
    expect(sceneWgsl).toMatch(/if \(escapeOnly && !skyIsLit\(\)\)/);
  });

  it("adds the first-bounce sky in shade.wgsl, tied to GI, and the sun tied to DI", () => {
    expect(shadeWgsl).toMatch(
      /fn unreusedSkyIllumination[\s\S]*?FLAG_GI_ENABLED[\s\S]*?skyRadiance\(dir\)/,
    );
    expect(shadeWgsl).toContain(
      "illumination += unreusedSkyIllumination(x, n);",
    );
    expect(shadeWgsl).toMatch(
      /FLAG_DI_ENABLED\) != 0u\) \{\s*illumination \+= celestialDiffuse\(x, n, vec3f\(1\.0\)\);/,
    );
  });

  it("leaves the GI reservoir ignoring a first-bounce miss", () => {
    expect(giWgsl).toContain("giSetM(&reservoir, 1.0);");
    expect(giWgsl).not.toContain("skyRadiance");
  });

  it("shows the sky on an escaped primary ray in every technique", () => {
    expect(gbufferWgsl).toContain(
      "vec4f(primarySkyPixel(vec2f(pixel) + vec2f(0.5)), 0.0)",
    );
    expect(referenceWgsl).toContain(
      "var radiance = primarySkyRadiance(primaryDirection);",
    );
    expect(bdptResolveWgsl).toMatch(
      /if \(!hit\.hit\) \{\s*return reservoirRadiance \+ primarySkyRadiance\(direction\);/,
    );
  });

  it("evaluates the sky and sun on BDPT's camera walk without a light subpath", () => {
    expect(bdptResolveWgsl).toContain(
      "bdptResolvedLighting(pixel, bdptRadiance(",
    );
    expect(bdptResolveWgsl).not.toContain("lightCount");
    expect(bdptSubpathWgsl).toMatch(
      /fn bdptBuildLightSubpath[\s\S]*?uni\.lightCount == 0u/,
    );
  });

  it("skips no camera-side sky or sun term when there is no emissive quad", () => {
    for (const source of [sceneWgsl, shadeWgsl, bdptResolveWgsl]) {
      expect(source).not.toMatch(/lightCount == 0u[^{]*\{[^}]*(sky|sun)/i);
    }
    // The early-out in next-event estimation guards the quad light only.
    expect(sceneWgsl).toMatch(
      /fn nextEventEstimation[\s\S]*?uni\.lightCount == 0u[\s\S]*?return vec3f\(0\.0\);/,
    );
    expect(sceneWgsl).toMatch(
      /if \(lightSampling\) \{\s*radiance \+= throughput \* nextEventEstimation/,
    );
  });

  it("traces diffuse spheres through the glass loops and resolves them as diffuse hits", () => {
    expect(
      [...sceneWgsl.matchAll(/i < uni\.shapeCount; i = i \+ 1u/g)].length,
    ).toBe(3);
    expect(sceneWgsl).toContain(
      "let diffuseSphere = shape.centerKind.w < -0.5;",
    );
    expect(sceneWgsl).toContain(
      "DIFFUSE_SPHERE_ID_BASE + resolved.materialIndex - 1u",
    );
    expect(sceneWgsl).toContain(
      "resolved.materialIndex = select(resolved.materialIndex, 0u, diffuseSphere);",
    );
    // Reading `quadCount` in the trace path stalls the BDPT spatial pass.
    expect(sceneWgsl).not.toMatch(/uni\.quadCount/);
  });

  it("gates BDPT's sky and sun walk on the direct and indirect toggles", () => {
    expect(bdptResolveWgsl).toContain("FLAG_DI_ENABLED");
    expect(bdptResolveWgsl).toContain("FLAG_GI_ENABLED");
    expect(bdptResolveWgsl).toMatch(
      /if \(!environmentLit && \(uni\.flags & FLAG_HAS_WATER\) == 0u\) \{\s*return reservoirRadiance;/,
    );
    expect(bdptResolveWgsl).toMatch(
      /if \(!environmentLit\) \{\s*return reservoirRadiance \+ reflection;/,
    );
  });

  it("ends a path at an emitter seen through glass whether or not it samples lights", () => {
    expect(sceneWgsl).toMatch(
      /if \(deltaScatter && maxComponent\(hit\.emission\) > 0\.0\) \{\s*if \(lightSampling\) \{[\s\S]*?\}\s*break;/,
    );
  });

  it("skips the delta first-bounce term unless the scene has glass or a mirror", () => {
    expect(shadeWgsl).toMatch(
      /fn unreusedDeltaIllumination[\s\S]*?FLAG_HAS_GLASS[\s\S]*?FLAG_HAS_MIRROR/,
    );
    expect(shadeWgsl).not.toMatch(
      /fn unreusedDeltaIllumination[\s\S]*?uni\.shapeCount/,
    );
  });

  it("reads the glass table only after ruling out a mirror", () => {
    expect(sceneWgsl).toMatch(
      /if \(isMirror\(materialIndex\)\) \{[\s\S]*?\} else if \(deltaScatter\) \{[\s\S]*?glassShapeAt\(materialIndex - 1u\)/,
    );
    expect(sceneWgsl).toMatch(
      /fn materialAlbedo\(materialIndex: u32\) -> vec3f \{\s*if \(!isGlass\(materialIndex\)\)/,
    );
    expect(transportWgsl).toMatch(
      /if \(isMirror\(hit\.materialIndex\)\) \{[\s\S]*?return scatter;\s*\}\s*let ior = glassShapeAt/,
    );
    expect(captureWgsl).toContain("!isGlass(entry.materialIndex)");
  });

  it("keeps the mirror constants of the shaders and the TypeScript side equal", () => {
    const wgsl = (source: string, name: string): number => {
      const match = new RegExp(`const ${name}: u32 = (\\w+)u;`).exec(source);
      if (match?.[1] === undefined) throw new Error(`${name} not found`);
      return Number(match[1]);
    };
    expect(wgsl(commonWgsl, "MIRROR_MATERIAL")).toBe(MIRROR_MATERIAL);
    expect(wgsl(commonWgsl, "FLAG_HAS_MIRROR")).toBe(FLAG_HAS_MIRROR);
    expect(wgsl(sceneMeshWgsl, "MESH_SURFACE_MIRROR")).toBe(0x80000);
    expect(wgsl(sceneMeshWgsl, "MESH_SURFACE_CUTAWAY")).toBe(0x100000);
  });

  it("sets the mirror flag only for a mesh with a mirror material", () => {
    const black = { albedo: vec3(0, 0, 0), emission: vec3(0, 0, 0) };
    const meshWith = (surface?: "water" | "mirror") =>
      buildMeshScene(
        makeSceneMesh({
          positions: new Float32Array(9),
          materialIds: new Uint32Array(1),
          materials: [surface === undefined ? black : { ...black, surface }],
        }),
      );
    expect(sceneFlags(meshWith("mirror")) & FLAG_HAS_MIRROR).not.toBe(0);
    expect(sceneFlags(meshWith("water")) & FLAG_HAS_MIRROR).toBe(0);
    expect(sceneFlags(meshWith()) & FLAG_HAS_MIRROR).toBe(0);
  });

  it("sets the glass flag only for a scene with glass shapes", () => {
    expect(sceneFlags(buildScene("glassShapes"))).toBe(FLAG_HAS_GLASS);
    expect(sceneFlags(buildScene("outdoor"))).toBe(0);
    expect(sceneFlags(buildFurnaceScene(vec3(1, 1, 1), vec3(1, 1, 1)))).toBe(0);
  });

  it("sizes BDPT vertex capacity from glass shapes alone", () => {
    expect(bdptVertexLimitForScene(3, buildScene("outdoor"))).toBe(
      bdptVertexLimitForScene(3, buildScene("classic")),
    );
    expect(
      bdptVertexLimitForScene(3, buildScene("glassShapes")),
    ).toBeGreaterThan(bdptVertexLimitForScene(3, buildScene("classic")));
  });
});
