import { describe, expect, it } from "vitest";

import { atmosphereModel, sunIrradianceAtGround } from "@/gi/atmosphere";
import { bdptVertexLimitForScene } from "@/gi/bdpt/pipeline";
import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import {
  BLACK_SKY,
  buildFurnaceScene,
  buildMeshScene,
  buildScene,
  MIRROR_MATERIAL,
  sunDirection,
} from "@/gi/scene";
import {
  clampSunAzimuth,
  clampSunElevation,
  DEFAULT_SETTINGS,
  FLAG_HAS_GLASS,
  FLAG_HAS_MIRROR,
  SUN_AZIMUTH_RANGE,
  SUN_ELEVATION_RANGE,
} from "@/gi/settings";
import bdptResolveWgsl from "@/gi/shaders/bdpt-resolve.wgsl?raw";
import bdptSubpathWgsl from "@/gi/shaders/bdpt-subpath.wgsl?raw";
import transportWgsl from "@/gi/shaders/bdpt-transport.wgsl?raw";
import captureWgsl from "@/gi/shaders/capture.wgsl?raw";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import gbufferWgsl from "@/gi/shaders/gbuffer.wgsl?raw";
import referenceWgsl from "@/gi/shaders/reference.wgsl?raw";
import giWgsl from "@/gi/shaders/restir-gi.wgsl?raw";
import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";
import shadeWgsl from "@/gi/shaders/shade.wgsl?raw";
import {
  SKY_LUT_AZIMUTH,
  SKY_LUT_ELEVATION,
  SKY_LUT_TEXELS,
  skyRadianceFromTable,
  skyTable,
} from "@/gi/sky-table";
import {
  createUniformData,
  MOON_LANES_OFFSET,
  MOON_SKY_LUT_OFFSET,
  RESERVOIR_STRIDE_OFFSET,
  sceneFlags,
  SKY_LANES_OFFSET,
  SKY_LUT_OFFSET,
  UNIFORM_BYTES,
  WATER_PHASE_OFFSET,
  writeSkyAndSun,
} from "@/gi/uniforms";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const allShaders = import.meta.glob<string>("./shaders/*.wgsl", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Everything that hand-builds or sizes a `Uniforms` buffer. */
const uniformWriters = {
  ...import.meta.glob<string>("./**/*.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
  ...import.meta.glob<string>("../../e2e-tests/**/*.{js,ts}", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
};

const WGSL_SIZES: Record<string, { size: number; align: number }> = {
  u32: { size: 4, align: 4 },
  f32: { size: 4, align: 4 },
  vec2u: { size: 8, align: 8 },
  vec4f: { size: 16, align: 16 },
  Camera: { size: 64, align: 16 },
};

const uniformLayout = (): {
  offsets: Record<string, number>;
  bytes: number;
} => {
  const body = /struct Uniforms \{([^}]*)\}/.exec(commonWgsl)?.[1] ?? "";
  const offsets: Record<string, number> = {};
  let offset = 0;
  let largest = 1;
  const members = body
    .replace(/\/\/[^\n]*/g, "")
    .matchAll(/(\w+)\s*:\s*(array<vec4f,\s*(\w+)>|\w+)\s*,/g);
  for (const match of members) {
    const [, name = "", type = "", count] = match;
    const layout =
      count === undefined
        ? WGSL_SIZES[type]
        : { size: 16 * wgslConstant(commonWgsl, count), align: 16 };
    if (layout === undefined) throw new Error(`unknown WGSL type ${type}`);
    offset = Math.ceil(offset / layout.align) * layout.align;
    offsets[name] = offset;
    offset += layout.size;
    largest = Math.max(largest, layout.align);
  }
  return { offsets, bytes: Math.ceil(offset / largest) * largest };
};

const uniformStructBytes = (): number => uniformLayout().bytes;

const definitions = (source: string, name: string): number =>
  [...source.matchAll(new RegExp(`fn ${name}\\(`, "g"))].length;

const withoutMoon = (
  sun: Pick<typeof DEFAULT_SETTINGS, "sunAzimuthDeg" | "sunElevationDeg">,
) => ({ ...DEFAULT_SETTINGS, ...sun, moonAgeDays: 0 });

describe("Uniforms buffer", () => {
  it("is exactly as large as the WGSL struct", () => {
    expect(UNIFORM_BYTES).toBe(uniformStructBytes());
    expect(createUniformData().byteLength).toBe(UNIFORM_BYTES);
  });

  it("writes the reservoir stride where the WGSL struct declares it", () => {
    expect(uniformLayout().offsets["reservoirStride"]).toBe(
      RESERVOIR_STRIDE_OFFSET,
    );
  });

  it("writes the water phase where the WGSL struct declares it", () => {
    expect(uniformLayout().offsets["waterPhase"]).toBe(WATER_PHASE_OFFSET);
  });

  it("writes the sky table where the WGSL struct declares it, as many texels as the shader reads", () => {
    expect(uniformLayout().offsets["skyTable"]).toBe(SKY_LUT_OFFSET);
    expect(wgslConstant(commonWgsl, "SKY_LUT_ELEVATION")).toBe(
      SKY_LUT_ELEVATION,
    );
    expect(wgslConstant(commonWgsl, "SKY_LUT_AZIMUTH")).toBe(SKY_LUT_AZIMUTH);
    expect(wgslConstant(commonWgsl, "SKY_LUT_TEXELS")).toBe(SKY_LUT_TEXELS);
    expect(SKY_LUT_ELEVATION * SKY_LUT_AZIMUTH).toBe(SKY_LUT_TEXELS);
  });

  it("declares the moon lanes where and in the order they are written", () => {
    const { offsets } = uniformLayout();
    expect(
      ["moonDirection", "moonRadianceScale", "moonToSun", "moonIrradiance"].map(
        (name) => offsets[name],
      ),
    ).toEqual([0, 16, 32, 48].map((at) => MOON_LANES_OFFSET + at));
    expect(offsets["moonSkyTable"]).toBe(MOON_SKY_LUT_OFFSET);
  });

  it("puts the sky and sun lanes after the first 224 bytes", () => {
    expect(SKY_LANES_OFFSET).toBe(224);
    const members = commonWgsl.slice(commonWgsl.indexOf("struct Uniforms"));
    expect(members.indexOf("transition: vec4f")).toBeLessThan(
      members.indexOf("skyHorizon: vec4f"),
    );
    for (const lane of [
      "skyHorizon",
      "skyZenith",
      "sunDirection",
      "sunIrradiance",
    ]) {
      expect(members).toContain(`${lane}: vec4f`);
    }
  });

  it("is sized from the shared constant wherever one is hand-built", () => {
    const offenders = Object.entries(uniformWriters)
      .filter(([path]) => !path.endsWith("sky-sun.test.ts"))
      .filter(([, source]) =>
        /ArrayBuffer\(\s*224\s*\)|size:\s*224\b|Array\(\s*56\s*\)/.test(source),
      )
      .map(([path]) => path);
    expect(offenders).toEqual([]);
    // A glob that matched nothing would make the check above vacuous.
    expect(Object.keys(uniformWriters).length).toBeGreaterThan(20);
  });

  it("writes the sky and the sun at the declared lanes", () => {
    const scene = buildScene("windowRoom");
    const view = new DataView(createUniformData());
    writeSkyAndSun(
      view,
      scene,
      withoutMoon({ sunAzimuthDeg: 0, sunElevationDeg: 90 }),
    );
    const lane = (index: number) =>
      [0, 4, 8].map((o) =>
        view.getFloat32(SKY_LANES_OFFSET + index * 16 + o, true),
      );
    expect(lane(0)).toEqual(Object.values(scene.sky.horizon).map(Math.fround));
    expect(lane(1)).toEqual(Object.values(scene.sky.zenith).map(Math.fround));
    expect(lane(2)[1]).toBeCloseTo(1);
    const incident = scene.sun.irradiance;
    const atGround = sunIrradianceAtGround(atmosphereModel(), 90, incident);
    expect(lane(3)).toEqual(
      [atGround.x, atGround.y, atGround.z].map(Math.fround),
    );
    expect(lane(3)[2]).toBeLessThan(incident.z);
  });

  it("attenuates the incident sun once, whatever the scene's own sun lane holds", () => {
    const scene = buildScene("outdoor");
    const view = new DataView(createUniformData());
    writeSkyAndSun(
      view,
      scene,
      withoutMoon({ sunAzimuthDeg: 0, sunElevationDeg: 30 }),
    );
    const written = [0, 4, 8].map((o) =>
      view.getFloat32(SKY_LANES_OFFSET + 3 * 16 + o, true),
    );
    const once = sunIrradianceAtGround(
      atmosphereModel(),
      30,
      scene.sun.irradiance,
    );
    expect(written).toEqual([once.x, once.y, once.z].map(Math.fround));
  });

  it("carries the share of the disc above the horizon beside the irradiance, and 1 without an atmosphere", () => {
    const lane = (scene: ReturnType<typeof buildScene>, elevation: number) => {
      const view = new DataView(createUniformData());
      writeSkyAndSun(
        view,
        scene,
        withoutMoon({ sunAzimuthDeg: 0, sunElevationDeg: elevation }),
      );
      return view.getFloat32(SKY_LANES_OFFSET + 3 * 16 + 12, true);
    };
    expect(lane(buildScene("outdoor"), 0)).toBeCloseTo(0.5, 6);
    expect(lane(buildScene("outdoor"), 30)).toBe(1);
    expect(lane(buildScene("classic"), 0)).toBe(1);
    expect(sceneWgsl).toMatch(
      /sunIrradiance\.xyz \/ max\(uni\.sunIrradiance\.w, 1e-6\)/,
    );
  });

  it("writes the sky table the shader reads, and turns the sun off below the horizon", () => {
    const scene = buildScene("outdoor");
    const view = new DataView(createUniformData());
    writeSkyAndSun(
      view,
      scene,
      withoutMoon({ sunAzimuthDeg: 0, sunElevationDeg: -10 }),
    );
    const written = new Float32Array(
      view.buffer,
      SKY_LUT_OFFSET,
      SKY_LUT_TEXELS * 4,
    );
    expect(written).toEqual(
      skyTable(atmosphereModel(), -10, scene.sun.irradiance),
    );
    expect(new Float32Array(view.buffer, SKY_LANES_OFFSET + 3 * 16, 3)).toEqual(
      new Float32Array(3),
    );
    const sun = sunDirection(0, -10);
    expect(skyRadianceFromTable(written, vec3(0, 1, 0), sun).z).toBeGreaterThan(
      0,
    );
  });

  it("leaves the lanes of a sky-less, sun-less scene zero", () => {
    const scene = buildScene("classic");
    const view = new DataView(createUniformData());
    writeSkyAndSun(view, scene, DEFAULT_SETTINGS);
    expect(scene.sky).toEqual(BLACK_SKY);
    const lanes = new Float32Array(view.buffer, SKY_LANES_OFFSET, 16);
    expect(lanes.slice(0, 3)).toEqual(new Float32Array(3));
    expect(lanes.slice(4, 7)).toEqual(new Float32Array(3));
    expect(lanes.slice(12, 16)).toEqual(new Float32Array([0, 0, 0, 1]));
  });

  it("clamps the sun angles to their ranges", () => {
    expect(clampSunAzimuth(-400)).toBe(SUN_AZIMUTH_RANGE.min);
    expect(clampSunAzimuth(400)).toBe(SUN_AZIMUTH_RANGE.max);
    expect(clampSunElevation(-50)).toBe(SUN_ELEVATION_RANGE.min);
    expect(clampSunElevation(120)).toBe(SUN_ELEVATION_RANGE.max);
    expect(clampSunElevation(33)).toBe(33);
  });
});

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
