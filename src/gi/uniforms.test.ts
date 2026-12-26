import { describe, expect, it } from "vitest";

import { atmosphereModel, irradianceAtGround } from "@/gi/atmosphere";
import { SUN_DISC } from "@/gi/celestial";
import { vec3 } from "@/gi/math";
import { moonDisc } from "@/gi/moon-disc";
import { BLACK_SKY, buildScene, sunDirection } from "@/gi/scene";
import {
  clampSunAzimuth,
  clampSunElevation,
  DEFAULT_SETTINGS,
  SUN_AZIMUTH_RANGE,
  SUN_ELEVATION_RANGE,
  sunTimePatch,
} from "@/gi/settings";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import kernelWgsl from "@/gi/shaders/scene.wgsl?raw";
import skyWgsl from "@/gi/shaders/scene-sky.wgsl?raw";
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
  SKY_LANES_OFFSET,
  SKY_LUT_OFFSET,
  UNIFORM_BYTES,
  WATER_PHASE_OFFSET,
  writeSkyAndBodies,
  writeToneCurve,
} from "@/gi/uniforms";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const sceneWgsl = `${kernelWgsl}\n${skyWgsl}`;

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

const withoutMoon = (
  sun: Pick<typeof DEFAULT_SETTINGS, "sunAzimuthDeg" | "sunElevationDeg">,
) => ({ ...DEFAULT_SETTINGS, ...sun, moonAgeDays: 0 });

const curve = (lnMin: number, value: number) => ({
  lnMin,
  lnMax: lnMin + 2,
  table: new Array<number>(101).fill(value),
  scale: 2,
  adapted: 9,
});

describe("the tone curve written to the uniforms", () => {
  it("writes the range, the built flag and the table, and clears the flag without a curve", () => {
    const view = new DataView(new ArrayBuffer(16 + 16 * 28));
    writeToneCurve(view, 16, null);
    expect(view.getFloat32(24, true)).toBe(0);
    writeToneCurve(view, 16, curve(3, 7));
    expect(
      [16, 20, 24, 32, 432, 448, 452].map((at) => view.getFloat32(at, true)),
    ).toEqual([3, 5, 1, 7, 7, 2, 9]);
    writeToneCurve(view, 16, null);
    expect(view.getFloat32(24, true)).toBe(0);
  });
});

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
      .filter(([path]) => !path.endsWith("uniforms.test.ts"))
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
    writeSkyAndBodies(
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
    const atGround = irradianceAtGround(
      atmosphereModel(),
      90,
      SUN_DISC.angularRadius,
      incident,
    );
    expect(lane(3)).toEqual(
      [atGround.x, atGround.y, atGround.z].map(Math.fround),
    );
    expect(lane(3)[2]).toBeLessThan(incident.z);
  });

  it("attenuates the incident sun once, whatever the scene's own sun lane holds", () => {
    const scene = buildScene("outdoor");
    const view = new DataView(createUniformData());
    writeSkyAndBodies(
      view,
      scene,
      withoutMoon({ sunAzimuthDeg: 0, sunElevationDeg: 30 }),
    );
    const written = [0, 4, 8].map((o) =>
      view.getFloat32(SKY_LANES_OFFSET + 3 * 16 + o, true),
    );
    const once = irradianceAtGround(
      atmosphereModel(),
      30,
      SUN_DISC.angularRadius,
      scene.sun.irradiance,
    );
    expect(written).toEqual([once.x, once.y, once.z].map(Math.fround));
  });

  it("carries the share of the disc above the horizon beside the irradiance, and 1 without an atmosphere", () => {
    const lane = (scene: ReturnType<typeof buildScene>, elevation: number) => {
      const view = new DataView(createUniformData());
      writeSkyAndBodies(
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
    writeSkyAndBodies(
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
    writeSkyAndBodies(view, scene, DEFAULT_SETTINGS);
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

const moonLanes = (scene: "outdoor" | "classic", sunHour: number) => {
  const view = new DataView(createUniformData());
  const settings = {
    ...DEFAULT_SETTINGS,
    ...sunTimePatch(DEFAULT_SETTINGS, { sunHour }),
  };
  writeSkyAndBodies(view, buildScene(scene), settings);
  const lanes = [0, 1, 2, 3].map((lane) =>
    [0, 4, 8, 12].map((at) =>
      view.getFloat32(MOON_LANES_OFFSET + lane * 16 + at, true),
    ),
  );
  return { lanes, settings };
};

describe("moon lanes of the uniforms", () => {
  it.each([12, 0])("writes the disc at %i h", (hour) => {
    const { lanes, settings } = moonLanes("outdoor", hour);
    const { direction, radianceScale, earthshine, toSun } = moonDisc(
      buildScene("outdoor").sun.irradiance,
      settings,
    );
    const expected = [
      [direction.x, direction.y, direction.z],
      [radianceScale.x, radianceScale.y, radianceScale.z, earthshine],
      [toSun.x, toSun.y, toSun.z, 0],
    ];
    expect([lanes[0]?.slice(0, 3), lanes[1], lanes[2]]).toEqual(
      expected.map((lane) => lane.map((value) => Math.fround(value))),
    );
  });

  it("is zero without an atmosphere", () => {
    expect(moonLanes("classic", 0).lanes.flat()).toEqual(
      Array.from({ length: 16 }, () => 0),
    );
  });
});
