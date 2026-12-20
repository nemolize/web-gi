import { describe, expect, it } from "vitest";

import {
  COMPARISON_MATRIX_BUDGET,
  COMPARISON_MATRIX_PROBE_BUDGET,
} from "@/gi/comparison-matrix";
import {
  activeAntiAliasing,
  activeLightingDivisor,
  autoComparisonMode,
  clampSunAzimuth,
  clampSunElevation,
  DEFAULT_SETTINGS,
  displayOnlyChange,
  FLAG_DENOISE,
  FLAG_DI_ENABLED,
  FLAG_DI_SPATIAL,
  FLAG_DI_TEMPORAL,
  FLAG_GI_ENABLED,
  FLAG_GI_SPATIAL,
  FLAG_GI_TEMPORAL,
  FLAG_GLARE,
  FLAG_LENS_FLARE,
  FLAG_PATH_TRACED,
  FLAG_PT_FALLBACK,
  FLAG_REFERENCE,
  FOG_DEFAULTS,
  harmlessChange,
  LIGHTING_DIVISOR_SHIFT,
  LIGHTING_DIVISORS,
  type LightingDivisor,
  MATRIX_ATROUS_TANGENT_SIGMAS,
  MATRIX_RESOLUTION_SCALES,
  MATRIX_SPATIAL_RADII,
  MATRIX_SPATIAL_SAMPLES,
  packFlags,
  rendersMedium,
  requiresAccumulationReset,
  sanitizedRenderQueryParams,
  sceneChangePatch,
  sceneRevertPatch,
  settingsFromSearch,
  shouldAutoMeasure,
  SUN_AZIMUTH_RANGE,
  SUN_ELEVATION_RANGE,
  sunOnlyChange,
  sunTimePatch,
  taaHistoryInvalidated,
  withFogMethod,
} from "@/gi/settings";
import { solarAngles } from "@/gi/sky-model";

describe("render query", () => {
  const terrainQuery = "?scene=generatedTerrain";

  it("starts Generated terrain with its scene lighting and the linked controls", () => {
    const search = `${terrainQuery}&terrainSeed=0&terrainCells=96&terrainRiverWidth=1.27`;
    expect(settingsFromSearch(search)).toEqual({
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("generatedTerrain", DEFAULT_SETTINGS),
      terrainSeed: 0,
      terrainCells: 96,
      terrainRiverWidth: 1.27,
    });
    expect(sanitizedRenderQueryParams(search).toString()).toBe(search.slice(1));
  });

  it.each([
    "terrainSeed=-1&terrainCells=31&terrainRiverWidth=0.79",
    "terrainSeed=4294967296&terrainCells=224&terrainRiverWidth=6.01",
    "terrainSeed=2.5&terrainCells=96.5&terrainRiverWidth=1e999",
    "terrainSeed=&terrainCells=0x60&terrainRiverWidth=+1.25",
  ])("discards invalid terrain values (%s)", (overrides) => {
    const search = `${terrainQuery}&${overrides}`;
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      terrainQuery.slice(1),
    );
    expect(settingsFromSearch(search)).toEqual(
      settingsFromSearch(terrainQuery),
    );
  });

  it("keeps a valid value alongside invalid and unknown settings", () => {
    const search = `${terrainQuery}&terrainSeed=4294967295&terrainCells=bad&unused=12`;
    expect(settingsFromSearch(search)).toEqual({
      ...settingsFromSearch(terrainQuery),
      terrainSeed: 4294967295,
    });
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "scene=generatedTerrain&terrainSeed=4294967295",
    );
  });

  it.each([
    "preset=heavy",
    "preset=matrix",
    "preset=probe",
    "compare=restir",
    "measure=auto",
  ])("keeps the existing benchmark scene with %s", (run) => {
    expect(
      settingsFromSearch(`${terrainQuery}&terrainCells=96&${run}`),
    ).toEqual(settingsFromSearch(`?${run}`));
  });

  it("ignores a scene query outside the scene-control registry", () => {
    expect(settingsFromSearch("?scene=constructor&terrainCells=96")).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it.each(["5", "10", "20"])(
    "records matrix duration=%s without changing render settings",
    (duration) => {
      const search = `?preset=matrix&duration=${duration}`;
      expect(sanitizedRenderQueryParams(search).get("duration")).toBe(duration);
      expect(settingsFromSearch(search)).toEqual(
        settingsFromSearch("?preset=matrix"),
      );
    },
  );

  it.each([
    "",
    "0",
    "-5",
    "1",
    "30",
    "10.0",
    "010",
    "1e1",
    "10s",
    "NaN",
    "Infinity",
  ])("ignores unsupported matrix duration=%s", (duration) => {
    expect(
      sanitizedRenderQueryParams(`?preset=matrix&duration=${duration}`).has(
        "duration",
      ),
    ).toBe(false);
  });

  it.each(["", "heavy", "probe"])(
    "ignores duration outside the matrix preset: %s",
    (preset) => {
      expect(
        sanitizedRenderQueryParams(`?preset=${preset}&duration=10`).has(
          "duration",
        ),
      ).toBe(false);
    },
  );

  it.each(["1024", "2048", "4096"])(
    "records matrix reference=%s without changing render settings",
    (reference) => {
      const search = `?preset=matrix&reference=${reference}`;
      expect(sanitizedRenderQueryParams(search).get("reference")).toBe(
        reference,
      );
      expect(settingsFromSearch(search)).toEqual(
        settingsFromSearch("?preset=matrix"),
      );
    },
  );

  it.each([
    "",
    "0",
    "512",
    "8192",
    "2048.0",
    "02048",
    "2e3",
    "NaN",
    "Infinity",
  ])("ignores unsupported matrix reference=%s", (reference) => {
    expect(
      sanitizedRenderQueryParams(`?preset=matrix&reference=${reference}`).has(
        "reference",
      ),
    ).toBe(false);
  });

  it.each(["", "heavy", "probe"])(
    "ignores reference outside the matrix preset: %s",
    (preset) => {
      expect(
        sanitizedRenderQueryParams(`?preset=${preset}&reference=2048`).has(
          "reference",
        ),
      ).toBe(false);
    },
  );

  it.each(["4", "8", "12"])(
    "records matrix repeats=%s without changing render settings",
    (repeats) => {
      const search = `?preset=matrix&repeats=${repeats}`;
      expect(sanitizedRenderQueryParams(search).get("repeats")).toBe(repeats);
      expect(settingsFromSearch(search)).toEqual(
        settingsFromSearch("?preset=matrix"),
      );
    },
  );

  it.each(["", "0", "2", "3", "5", "16", "8.0", "08", "NaN", "Infinity"])(
    "ignores unsupported matrix repeats=%s",
    (repeats) => {
      expect(
        sanitizedRenderQueryParams(`?preset=matrix&repeats=${repeats}`).has(
          "repeats",
        ),
      ).toBe(false);
    },
  );

  it.each(["", "heavy", "probe"])(
    "ignores repeats outside the matrix preset: %s",
    (preset) => {
      expect(
        sanitizedRenderQueryParams(`?preset=${preset}&repeats=8`).has(
          "repeats",
        ),
      ).toBe(false);
    },
  );

  it("loads the heavy benchmark preset with a selected renderer", () => {
    expect(
      settingsFromSearch("?preset=heavy&mode=path-traced&measure=auto"),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      scene: "manyLights",
      mode: "path-traced",
      diCandidates: 32,
      spatialSamples: 8,
      maxBounces: 6,
      resolutionScale: 0.75,
    });
    expect(
      shouldAutoMeasure("?preset=heavy&mode=path-traced&measure=auto"),
    ).toBe(true);
  });

  it("drops unsupported values and unrelated query data", () => {
    expect(settingsFromSearch("?preset=other&mode=invalid")).toEqual(
      DEFAULT_SETTINGS,
    );
    expect(
      sanitizedRenderQueryParams(
        "?preset=heavy&mode=restir&measure=auto&token=secret",
      ).toString(),
    ).toBe("preset=heavy&mode=restir&measure=auto");
    expect(shouldAutoMeasure("?measure=1")).toBe(false);
  });

  it("starts automatic comparisons in reference mode", () => {
    const search = "?preset=heavy&compare=path-traced";
    expect(settingsFromSearch(search)).toEqual({
      ...DEFAULT_SETTINGS,
      scene: "manyLights",
      mode: "reference",
      diCandidates: 32,
      spatialSamples: 8,
      maxBounces: 6,
      resolutionScale: 0.75,
    });
    expect(autoComparisonMode(search)).toBe("path-traced");
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "preset=heavy&compare=path-traced",
    );
  });

  it("does not combine automatic comparison and performance capture", () => {
    const search = "?compare=restir&mode=path-traced&measure=auto";
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "compare=restir",
    );
    expect(settingsFromSearch(search).mode).toBe("reference");
    expect(shouldAutoMeasure(search)).toBe(false);
    expect(autoComparisonMode("?compare=invalid")).toBeNull();
  });

  it("loads the paired comparison matrix as one self-contained preset", () => {
    const search =
      "?preset=matrix&compare=restir&mode=path-traced&measure=auto&token=secret";
    expect(settingsFromSearch(search)).toEqual({
      ...DEFAULT_SETTINGS,
      scene: "manyLights",
      mode: "reference",
      diCandidates: 32,
      spatialSamples: 8,
      maxBounces: 6,
      resolutionScale: 0.75,
    });
    expect(autoComparisonMode(search)).toBe("matrix");
    expect(shouldAutoMeasure(search)).toBe(false);
    expect(sanitizedRenderQueryParams(search).toString()).toBe("preset=matrix");
  });

  it("throttles the matrix to an allowlisted resolution scale", () => {
    const search = "?preset=matrix&scale=0.4";
    expect(settingsFromSearch(search)).toEqual({
      ...DEFAULT_SETTINGS,
      scene: "manyLights",
      mode: "reference",
      diCandidates: 32,
      spatialSamples: 8,
      maxBounces: 6,
      resolutionScale: 0.4,
    });
    expect(autoComparisonMode(search)).toBe("matrix");
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "preset=matrix&scale=0.4",
    );
  });

  it("keeps every allowlisted scale a number the renderer can use", () => {
    for (const scale of MATRIX_RESOLUTION_SCALES) {
      const resolved = settingsFromSearch(
        `?preset=matrix&scale=${scale}`,
      ).resolutionScale;
      expect(resolved).toBe(Number(scale));
      expect(resolved).toBeGreaterThan(0);
      expect(resolved).toBeLessThanOrEqual(1);
    }
  });

  it("loads the probe preset like the matrix, on the same settings", () => {
    const search = "?preset=probe";
    expect(settingsFromSearch(search)).toEqual(
      settingsFromSearch("?preset=matrix"),
    );
    expect(autoComparisonMode(search)).toBe("probe");
    expect(sanitizedRenderQueryParams(search).toString()).toBe("preset=probe");
  });

  it("takes the same overrides on the probe preset", () => {
    const search = "?preset=probe&scale=0.25&radius=0.02&samples=0";
    const settings = settingsFromSearch(search);
    expect(settings.resolutionScale).toBe(0.25);
    expect(settings.spatialRadius).toBe(0.02);
    expect(settings.spatialSamples).toBe(0);
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "preset=probe&scale=0.25&radius=0.02&samples=0",
    );
  });

  // The probe trades away dispersion and oracle accuracy, so a run recorded
  // under it must not read as one recorded under the matrix budget.
  it("keeps the probe budget cheaper and distinguishable", () => {
    expect(COMPARISON_MATRIX_PROBE_BUDGET.repeats).toBeLessThan(
      COMPARISON_MATRIX_BUDGET.repeats,
    );
    expect(COMPARISON_MATRIX_PROBE_BUDGET.referenceFrames).toBeLessThan(
      COMPARISON_MATRIX_BUDGET.referenceFrames,
    );
    expect(COMPARISON_MATRIX_PROBE_BUDGET.durationMs).toBeLessThan(
      COMPARISON_MATRIX_BUDGET.durationMs,
    );
    expect(COMPARISON_MATRIX_PROBE_BUDGET.repeats % 2).toBe(0);
  });

  it("overrides the spatial reuse radius for the matrix", () => {
    const search = "?preset=matrix&radius=0.02";
    expect(settingsFromSearch(search).spatialRadius).toBe(0.02);
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "preset=matrix&radius=0.02",
    );
  });

  it("overrides the a-trous tangential sigma for the matrix", () => {
    const search = "?preset=matrix&tangent=0.32";
    expect(settingsFromSearch("?preset=matrix").atrousTangentSigma).toBe(0.08);
    expect(settingsFromSearch(search).atrousTangentSigma).toBe(0.32);
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "preset=matrix&tangent=0.32",
    );
  });

  it("keeps every allowlisted tangential sigma usable by the renderer", () => {
    for (const sigma of MATRIX_ATROUS_TANGENT_SIGMAS) {
      const resolved = settingsFromSearch(
        `?preset=matrix&tangent=${sigma}`,
      ).atrousTangentSigma;
      expect(resolved).toBe(Number(sigma));
      expect(resolved).toBeGreaterThan(0);
    }
  });

  it("ignores a tangential sigma outside the allowlist", () => {
    for (const search of [
      "?preset=matrix&tangent=0.05",
      "?preset=matrix&tangent=0.08m",
      "?preset=matrix&tangent=abc",
      "?preset=matrix&tangent=",
      "?preset=matrix&tangent=-0.08",
      "?preset=matrix&tangent=0",
    ]) {
      expect(settingsFromSearch(search).atrousTangentSigma).toBe(0.08);
      expect(sanitizedRenderQueryParams(search).toString()).toBe(
        "preset=matrix",
      );
    }
  });

  it("keeps every allowlisted radius a number the renderer can use", () => {
    for (const radius of MATRIX_SPATIAL_RADII) {
      const resolved = settingsFromSearch(
        `?preset=matrix&radius=${radius}`,
      ).spatialRadius;
      expect(resolved).toBe(Number(radius));
      expect(resolved).toBeGreaterThan(0);
    }
  });

  it("combines every matrix override", () => {
    const search =
      "?preset=matrix&scale=0.25&radius=0.02&tangent=0.16&samples=0&candidates=64&bounces=12";
    const settings = settingsFromSearch(search);
    expect(settings.resolutionScale).toBe(0.25);
    expect(settings.spatialRadius).toBe(0.02);
    expect(settings.spatialSamples).toBe(0);
    expect(settings.atrousTangentSigma).toBe(0.16);
    expect(settings.diCandidates).toBe(64);
    expect(settings.maxBounces).toBe(12);
    expect(sanitizedRenderQueryParams(search).toString()).toBe(search.slice(1));
  });

  it.each(["matrix", "probe"])(
    "records and applies DI candidates for %s",
    (preset) => {
      for (const candidates of [8, 16, 32, 64, 128]) {
        const search = `?preset=${preset}&candidates=${candidates}`;
        expect(settingsFromSearch(search)).toEqual({
          ...settingsFromSearch(`?preset=${preset}`),
          diCandidates: candidates,
        });
        expect(sanitizedRenderQueryParams(search).toString()).toBe(
          search.slice(1),
        );
      }
      for (const value of [
        "",
        "0",
        "-1",
        "256",
        "33",
        "64.0",
        "64x",
        "NaN",
        "Infinity",
      ]) {
        const search = `?preset=${preset}&candidates=${value}`;
        expect(settingsFromSearch(search).diCandidates).toBe(32);
        expect(sanitizedRenderQueryParams(search).toString()).toBe(
          `preset=${preset}`,
        );
      }
    },
  );

  it("limits DI candidate overrides to comparison presets", () => {
    for (const search of ["?candidates=128", "?preset=heavy&candidates=128"]) {
      expect(settingsFromSearch(search)).toEqual(
        settingsFromSearch(search.replace(/&?candidates=128/, "")),
      );
      expect(sanitizedRenderQueryParams(search).has("candidates")).toBe(false);
    }
  });

  it.each(["matrix", "probe"])(
    "records and applies bounce budgets for %s",
    (preset) => {
      for (const bounces of [1, 2, 3, 4, 6, 8, 12]) {
        const search = `?preset=${preset}&bounces=${bounces}`;
        expect(settingsFromSearch(search)).toEqual({
          ...settingsFromSearch(`?preset=${preset}`),
          maxBounces: bounces,
        });
        expect(sanitizedRenderQueryParams(search).toString()).toBe(
          search.slice(1),
        );
      }
      for (const value of [
        "",
        "0",
        "-1",
        "5",
        "13",
        "8.0",
        "8x",
        "NaN",
        "Infinity",
      ]) {
        const search = `?preset=${preset}&bounces=${value}`;
        expect(settingsFromSearch(search)).toEqual(
          settingsFromSearch(`?preset=${preset}`),
        );
        expect(sanitizedRenderQueryParams(search).toString()).toBe(
          `preset=${preset}`,
        );
      }
    },
  );

  it.each(["", "heavy"])(
    "ignores bounce overrides outside comparison presets: %s",
    (preset) => {
      const search = `?preset=${preset}`;
      expect(settingsFromSearch(`${search}&bounces=12`)).toEqual(
        settingsFromSearch(search),
      );
      expect(
        sanitizedRenderQueryParams(`${search}&bounces=12`).has("bounces"),
      ).toBe(false);
    },
  );

  it("overrides the neighbour count the matrix preset would otherwise set (#90's discriminator)", () => {
    const search = "?preset=matrix&samples=0";
    expect(settingsFromSearch("?preset=matrix").spatialSamples).toBe(8);
    expect(settingsFromSearch(search).spatialSamples).toBe(0);
    expect(sanitizedRenderQueryParams(search).toString()).toBe(
      "preset=matrix&samples=0",
    );
  });

  it("keeps every allowlisted neighbour count a number the renderer can use", () => {
    for (const samples of MATRIX_SPATIAL_SAMPLES) {
      const resolved = settingsFromSearch(
        `?preset=matrix&samples=${samples}`,
      ).spatialSamples;
      expect(resolved).toBe(Number(samples));
      expect(Number.isInteger(resolved)).toBe(true);
      expect(resolved).toBeGreaterThanOrEqual(0);
    }
  });

  it.each(["matrix", "probe"])(
    "accepts extended spatial budgets for %s without changing other settings",
    (preset) => {
      for (const samples of [16, 32]) {
        const search = `?preset=${preset}&samples=${String(samples)}`;
        expect(settingsFromSearch(search)).toEqual({
          ...settingsFromSearch(`?preset=${preset}`),
          spatialSamples: samples,
        });
        expect(sanitizedRenderQueryParams(search).get("samples")).toBe(
          String(samples),
        );
      }
    },
  );

  it("ignores a neighbour count outside the allowlist", () => {
    for (const search of [
      "?preset=matrix&samples=3",
      "?preset=matrix&samples=64",
      "?preset=matrix&samples=0px",
      "?preset=matrix&samples=abc",
      "?preset=matrix&samples=",
      "?preset=matrix&samples=-1",
    ]) {
      expect(settingsFromSearch(search).spatialSamples).toBe(8);
      expect(sanitizedRenderQueryParams(search).toString()).toBe(
        "preset=matrix",
      );
    }
  });

  it("does not accept a neighbour count outside the matrix preset", () => {
    expect(settingsFromSearch("?samples=0").spatialSamples).toBe(4);
    expect(settingsFromSearch("?preset=heavy&samples=0").spatialSamples).toBe(
      8,
    );
  });

  it("ignores a radius outside the allowlist", () => {
    for (const search of [
      "?preset=matrix&radius=7",
      "?preset=matrix&radius=8px",
      "?preset=matrix&radius=abc",
      "?preset=matrix&radius=",
      "?preset=matrix&radius=-8",
    ]) {
      expect(settingsFromSearch(search).spatialRadius).toBe(0.04);
      expect(sanitizedRenderQueryParams(search).toString()).toBe(
        "preset=matrix",
      );
    }
  });

  // The value is allowlisted, so only the preset gate can be rejecting it.
  it("does not accept a radius outside the matrix preset", () => {
    expect(settingsFromSearch("?radius=0.02").spatialRadius).toBe(0.04);
    expect(settingsFromSearch("?preset=heavy&radius=0.02").spatialRadius).toBe(
      0.04,
    );
  });

  it("ignores a scale outside the allowlist", () => {
    for (const search of [
      "?preset=matrix&scale=0.42",
      "?preset=matrix&scale=0.4x",
      "?preset=matrix&scale=abc",
      "?preset=matrix&scale=",
      "?preset=matrix&scale=2",
      "?preset=matrix&scale=-0.4",
    ]) {
      expect(settingsFromSearch(search).resolutionScale).toBe(0.75);
      expect(sanitizedRenderQueryParams(search).toString()).toBe(
        "preset=matrix",
      );
    }
  });

  it("does not accept a scale outside the matrix preset", () => {
    expect(settingsFromSearch("?scale=0.4").resolutionScale).toBe(0.75);
    expect(settingsFromSearch("?preset=heavy&scale=0.4").resolutionScale).toBe(
      0.75,
    );
    expect(
      sanitizedRenderQueryParams("?preset=heavy&scale=0.4").toString(),
    ).toBe("preset=heavy");
  });
});

describe("packFlags", () => {
  it("sets every bit when all stages are on", () => {
    expect(packFlags(DEFAULT_SETTINGS)).toBe(
      FLAG_DI_ENABLED |
        FLAG_DI_TEMPORAL |
        FLAG_DI_SPATIAL |
        FLAG_GI_ENABLED |
        FLAG_GI_TEMPORAL |
        FLAG_GI_SPATIAL |
        FLAG_DENOISE |
        FLAG_PT_FALLBACK |
        FLAG_GLARE |
        FLAG_LENS_FLARE |
        (2 << LIGHTING_DIVISOR_SHIFT),
    );
  });

  it("clears only the toggled stage", () => {
    const flags = packFlags({ ...DEFAULT_SETTINGS, giSpatial: false });
    expect(flags & FLAG_GI_SPATIAL).toBe(0);
    expect(flags & FLAG_GI_TEMPORAL).toBe(FLAG_GI_TEMPORAL);
  });
});

describe("sunTimePatch", () => {
  const noon = { ...DEFAULT_SETTINGS, sunDayOfYear: 80, sunHour: 12 };

  it("makes the sun angles follow a new day and hour", () => {
    const expected = solarAngles(80, 12);
    const patch = sunTimePatch(noon, {});
    expect(patch.sunElevationDeg).toBeCloseTo(expected.elevationDeg, 5);
    expect(sunTimePatch(noon, { sunHour: 7 })).toMatchObject({ sunHour: 7 });
  });

  it("moves the sun when the place changes", () => {
    const tokyo = sunTimePatch(noon, {});
    const sydney = sunTimePatch(noon, {
      latitudeDeg: -33.87,
      longitudeDeg: 151.2,
    });
    expect(sydney).toMatchObject({ latitudeDeg: -33.87, longitudeDeg: 151.2 });
    expect(Math.abs(sydney.sunAzimuthDeg ?? 0)).toBeGreaterThan(90);
    expect(sydney.sunAzimuthDeg).not.toBeCloseTo(tokyo.sunAzimuthDeg ?? 0, 0);
  });

  it("keeps a sun below the horizon, so the night is not lit from above", () => {
    expect(sunTimePatch(noon, { sunHour: 0 }).sunElevationDeg).toBeLessThan(0);
  });
});

describe("sceneChangePatch", () => {
  it.each([
    ["sanFrancisco", "berlin"],
    ["berlin", "sanFrancisco"],
  ] as const)(
    "keeps %s's own sun when %s fails to load over it",
    (shown, failed) => {
      const inShown = {
        ...DEFAULT_SETTINGS,
        ...sceneChangePatch(shown, DEFAULT_SETTINGS),
      };
      const picked = { ...inShown, ...sceneChangePatch(failed, inShown) };

      expect(sceneRevertPatch(shown, picked)).toMatchObject({
        exposure: inShown.exposure,
        sunHour: inShown.sunHour,
        latitudeDeg: inShown.latitudeDeg,
      });
    },
  );

  it("opens Berlin on its summer evening at its own exposure", () => {
    expect(sceneChangePatch("berlin", DEFAULT_SETTINGS)).toMatchObject({
      autoExposure: false,
      exposure: 0.85,
      sunHour: 18.25,
      latitudeDeg: 52.5,
    });
  });

  it("gives back the viewer's own exposure after a sunset scene", () => {
    const mine = {
      ...DEFAULT_SETTINGS,
      autoExposure: false,
      exposure: 0.8,
    };
    const inside = { ...mine, ...sceneChangePatch("sanFrancisco", mine) };

    expect(sceneChangePatch("classic", inside)).toMatchObject({
      autoExposure: false,
      exposure: 0.8,
    });
  });

  it("fixes the exposure for a sunset scene and restores it on leaving", () => {
    const entered = sceneChangePatch("sanFrancisco", DEFAULT_SETTINGS);
    expect(entered).toMatchObject({ autoExposure: false, exposure: 1.4 });

    expect(
      sceneChangePatch("classic", { ...DEFAULT_SETTINGS, ...entered }),
    ).toMatchObject({ autoExposure: true, exposure: 1 });
    expect(sceneChangePatch("outdoor", DEFAULT_SETTINGS)).not.toHaveProperty(
      "autoExposure",
    );
  });

  it("keeps the sun the place, date and time show", () => {
    const patch = sceneChangePatch("windowRoom", {
      ...DEFAULT_SETTINGS,
      sunHour: 9,
    });
    expect(patch.scene).toBe("windowRoom");
    expect(patch).toMatchObject(
      sunTimePatch({ ...DEFAULT_SETTINGS, sunHour: 9 }, {}),
    );
  });

  it("starts from the sun that the default date, time and place give", () => {
    const expected = solarAngles(172, 15);
    expect(DEFAULT_SETTINGS.sunAzimuthDeg).toBeCloseTo(expected.azimuthDeg, 5);
    expect(DEFAULT_SETTINGS.sunElevationDeg).toBeCloseTo(
      expected.elevationDeg,
      5,
    );
  });

  it("clamps the sun angles to their ranges", () => {
    expect(clampSunAzimuth(-400)).toBe(SUN_AZIMUTH_RANGE.min);
    expect(clampSunAzimuth(400)).toBe(SUN_AZIMUTH_RANGE.max);
    expect(clampSunElevation(-50)).toBe(SUN_ELEVATION_RANGE.min);
    expect(clampSunElevation(120)).toBe(SUN_ELEVATION_RANGE.max);
  });
});

describe("sunOnlyChange", () => {
  it("is true only when nothing but the sun, place and time differ", () => {
    const moved = { ...DEFAULT_SETTINGS, sunHour: 9, latitudeDeg: 10 };
    expect(sunOnlyChange(DEFAULT_SETTINGS, moved)).toBe(true);
    expect(sunOnlyChange(DEFAULT_SETTINGS, { ...moved, exposure: 2 })).toBe(
      false,
    );
  });
});

describe("requiresAccumulationReset", () => {
  it("resets when a sampling stage changes", () => {
    expect(
      requiresAccumulationReset(DEFAULT_SETTINGS, {
        ...DEFAULT_SETTINGS,
        diCandidates: 16,
      }),
    ).toBe(true);
  });

  it("ignores the sun keys for a scene the sun does not light", () => {
    expect(
      requiresAccumulationReset(
        DEFAULT_SETTINGS,
        { ...DEFAULT_SETTINGS, sunHour: DEFAULT_SETTINGS.sunHour + 1 },
        false,
      ),
    ).toBe(false);
  });

  it.each(["sunAzimuthDeg", "sunElevationDeg"] as const)(
    "resets when %s changes, because the lighting changed",
    (key) => {
      expect(
        requiresAccumulationReset(DEFAULT_SETTINGS, {
          ...DEFAULT_SETTINGS,
          [key]: DEFAULT_SETTINGS[key] + 5,
        }),
      ).toBe(true);
      expect(
        requiresAccumulationReset(DEFAULT_SETTINGS, DEFAULT_SETTINGS),
      ).toBe(false);
    },
  );

  // These only affect how the accumulated estimate is displayed or how far it
  // is allowed to run, so throwing away converged samples would be wasteful.
  it.each(["denoise", "exposure", "maxHistory"] as const)(
    "keeps history when %s changes",
    (key) => {
      const next = { ...DEFAULT_SETTINGS, [key]: DEFAULT_SETTINGS[key] };
      const changed =
        key === "denoise"
          ? { ...next, denoise: !DEFAULT_SETTINGS.denoise }
          : { ...next, [key]: DEFAULT_SETTINGS[key] + 1 };
      expect(requiresAccumulationReset(DEFAULT_SETTINGS, changed)).toBe(false);
    },
  );
});

it("meters the exposure by default, applies the slider only when it is off, and keeps history either way", () => {
  expect(DEFAULT_SETTINGS.autoExposure).toBe(true);
  expect(
    requiresAccumulationReset(DEFAULT_SETTINGS, {
      ...DEFAULT_SETTINGS,
      autoExposure: false,
    }),
  ).toBe(false);
  expect(
    packFlags({ ...DEFAULT_SETTINGS, mode: "reference" }) & FLAG_REFERENCE,
  ).toBe(FLAG_REFERENCE);
  expect(packFlags(DEFAULT_SETTINGS) & FLAG_REFERENCE).toBe(0);
});

it("keeps accumulation when glare or lens flare is toggled, and sends each to the display flags", () => {
  expect(DEFAULT_SETTINGS.glare).toBe(true);
  expect(DEFAULT_SETTINGS.lensFlare).toBe(true);
  for (const key of ["glare", "lensFlare"] as const) {
    expect(
      requiresAccumulationReset(DEFAULT_SETTINGS, {
        ...DEFAULT_SETTINGS,
        [key]: false,
      }),
    ).toBe(false);
  }
  const bare = packFlags({
    ...DEFAULT_SETTINGS,
    glare: false,
    lensFlare: false,
  });
  expect(bare & (FLAG_GLARE | FLAG_LENS_FLARE)).toBe(0);
});

it("treats only glare, lens flare and anti-aliasing changes as display-only", () => {
  expect(
    displayOnlyChange(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, glare: false }),
  ).toBe(true);
  expect(
    displayOnlyChange(DEFAULT_SETTINGS, {
      ...DEFAULT_SETTINGS,
      lensFlare: false,
      glare: false,
    }),
  ).toBe(true);
  expect(
    displayOnlyChange(DEFAULT_SETTINGS, {
      ...DEFAULT_SETTINGS,
      glare: false,
      exposure: 2,
    }),
  ).toBe(false);
});

it("defaults anti-aliasing to FXAA and treats its change as display-only", () => {
  expect(DEFAULT_SETTINGS.antiAliasing).toBe("fxaa");
  const next = { ...DEFAULT_SETTINGS, antiAliasing: "smaa" } as const;
  expect(displayOnlyChange(DEFAULT_SETTINGS, next)).toBe(true);
  expect(harmlessChange(DEFAULT_SETTINGS, next, true)).toBe(true);
  expect(requiresAccumulationReset(DEFAULT_SETTINGS, next)).toBe(false);
});

it("applies the chosen anti-aliasing except where jittered samples are already averaged (Reference, BDPT)", () => {
  for (const mode of ["restir", "path-traced"] as const) {
    expect(
      activeAntiAliasing({ mode, restirMethod: "gi", antiAliasing: "smaa" }),
    ).toBe("smaa");
  }
  expect(
    activeAntiAliasing({
      mode: "reference",
      restirMethod: "gi",
      antiAliasing: "smaa",
    }),
  ).toBe("off");
  expect(
    activeAntiAliasing({
      mode: "restir",
      restirMethod: "bdpt",
      antiAliasing: "smaa",
    }),
  ).toBe("off");
});

it("accepts TAA as a display-only change and bypasses it with Reference and BDPT as it does the filters", () => {
  const next = { ...DEFAULT_SETTINGS, antiAliasing: "taa" } as const;
  expect(DEFAULT_SETTINGS.antiAliasing).toBe("fxaa");
  expect(displayOnlyChange(DEFAULT_SETTINGS, next)).toBe(true);
  expect(requiresAccumulationReset(DEFAULT_SETTINGS, next)).toBe(false);
  expect(
    activeAntiAliasing({
      mode: "restir",
      restirMethod: "gi",
      antiAliasing: "taa",
    }),
  ).toBe("taa");
  for (const target of [
    { mode: "reference", restirMethod: "gi" },
    { mode: "restir", restirMethod: "bdpt" },
  ] as const) {
    expect(activeAntiAliasing({ ...target, antiAliasing: "taa" })).toBe("off");
  }
});

it("invalidates TAA history on a denoiser change, which does not reset lighting accumulation, but not on exposure or display changes", () => {
  const denoise = { ...DEFAULT_SETTINGS, denoise: !DEFAULT_SETTINGS.denoise };
  expect(requiresAccumulationReset(DEFAULT_SETTINGS, denoise)).toBe(false);
  expect(taaHistoryInvalidated(DEFAULT_SETTINGS, denoise)).toBe(true);
  for (const patch of [
    { exposure: 2 },
    { autoExposure: !DEFAULT_SETTINGS.autoExposure },
    { glare: !DEFAULT_SETTINGS.glare },
    { antiAliasing: "taa" },
  ] as const) {
    expect(
      taaHistoryInvalidated(DEFAULT_SETTINGS, {
        ...DEFAULT_SETTINGS,
        ...patch,
      }),
    ).toBe(false);
  }
});

it("retains only valid BDPT execution overrides in shared measurement URLs", () => {
  expect(
    sanitizedRenderQueryParams(
      "?restir=bdpt&bdptWorkgroupSize=4&bdptDispatchPixels=4096&token=private",
    ).toString(),
  ).toBe("bdptWorkgroupSize=4&bdptDispatchPixels=4096&restir=bdpt");
  for (const value of ["-1", "NaN", "1.5", "9007199254740992"])
    expect(
      sanitizedRenderQueryParams(
        `?bdptDispatchPixels=${value}&bdptWorkgroupSize=2`,
      ).toString(),
    ).toBe("");
});

describe("lighting divisor", () => {
  const four: LightingDivisor = 4;
  const with4 = { ...DEFAULT_SETTINGS, lightingDivisor: four };

  it.each([
    [{ mode: "restir", restirMethod: "gi" }, 4],
    [{ mode: "restir", restirMethod: "pt-fallback" }, 4],
    [{ mode: "restir", restirMethod: "bdpt" }, 1],
    [{ mode: "path-traced", restirMethod: "bdpt" }, 4],
    [{ mode: "reference", restirMethod: "gi" }, 1],
  ] as const)("with %o is %i", (patch, divisor) => {
    const settings = { ...with4, ...patch };
    expect(activeLightingDivisor(settings)).toBe(divisor);
    expect(packFlags(settings) >>> LIGHTING_DIVISOR_SHIFT).toBe(divisor);
  });

  it("is on at half by default", () => {
    expect(DEFAULT_SETTINGS.lightingDivisor).toBe(2);
    expect(activeLightingDivisor(DEFAULT_SETTINGS)).toBe(2);
  });

  it.each([0, 1.5, 5, -2, Number.NaN])("treats %s as not reduced", (value) => {
    expect(
      activeLightingDivisor({ ...DEFAULT_SETTINGS, lightingDivisor: value }),
    ).toBe(1);
  });

  it("offers divisors the three-bit flag field can carry", () => {
    expect(Math.max(...LIGHTING_DIVISORS)).toBeLessThan(8);
  });

  it("resets history when changed", () => {
    expect(requiresAccumulationReset(DEFAULT_SETTINGS, with4)).toBe(true);
    expect(requiresAccumulationReset(with4, DEFAULT_SETTINGS)).toBe(true);
  });
});

it("tells the shaders when Denoised PT is selected", () => {
  const traced = packFlags({ ...DEFAULT_SETTINGS, mode: "path-traced" });
  expect(traced & FLAG_PATH_TRACED).toBe(FLAG_PATH_TRACED);
  expect(packFlags(DEFAULT_SETTINGS) & FLAG_PATH_TRACED).toBe(0);
});

describe("fog settings", () => {
  const fogged = {
    ...DEFAULT_SETTINGS,
    fogEnabled: true,
    fogVisibilityMetres: 200,
    fogScaleHeightMetres: 20,
    fogScatterLimit: 64,
  };

  it("start off, with nonzero values the panel can show", () => {
    expect(DEFAULT_SETTINGS.fogEnabled).toBe(false);
    for (const value of [
      DEFAULT_SETTINGS.fogVisibilityMetres,
      DEFAULT_SETTINGS.fogScaleHeightMetres,
      DEFAULT_SETTINGS.fogScatterLimit,
    ]) {
      expect(value).toBeGreaterThan(0);
    }
    expect(DEFAULT_SETTINGS).toMatchObject(FOG_DEFAULTS);
  });

  it("reset to their defaults whenever the scene changes", () => {
    expect({ ...fogged, ...sceneChangePatch("outdoor", fogged) }).toMatchObject(
      FOG_DEFAULTS,
    );
  });

  it("are reset again when a scene that fails to load is reverted", () => {
    const picked = { ...fogged, ...sceneChangePatch("berlin", fogged) };
    expect({ ...picked, ...sceneRevertPatch("outdoor", picked) }).toMatchObject(
      FOG_DEFAULTS,
    );
  });

  it("start off on a link that opens a scene", () => {
    expect(settingsFromSearch("?scene=outdoor")).toMatchObject(FOG_DEFAULTS);
  });

  it("render in every method but ReSTIR BDPT", () => {
    expect(rendersMedium({ mode: "restir", restirMethod: "gi" })).toBe(true);
    expect(rendersMedium({ mode: "restir", restirMethod: "pt-fallback" })).toBe(
      true,
    );
    expect(rendersMedium({ mode: "path-traced", restirMethod: "bdpt" })).toBe(
      true,
    );
    expect(rendersMedium({ mode: "reference", restirMethod: "bdpt" })).toBe(
      true,
    );
    expect(rendersMedium({ mode: "restir", restirMethod: "bdpt" })).toBe(false);
  });

  it("turn ReSTIR BDPT into ReSTIR + PT fallback while fog is on, whichever was chosen last", () => {
    const bdpt = { ...DEFAULT_SETTINGS, restirMethod: "bdpt" } as const;
    expect(withFogMethod(bdpt).restirMethod).toBe("bdpt");
    expect(withFogMethod({ ...bdpt, fogEnabled: true })).toMatchObject({
      restirMethod: "pt-fallback",
      fogEnabled: true,
    });
    expect(withFogMethod({ ...fogged, restirMethod: "gi" }).restirMethod).toBe(
      "gi",
    );
  });

  it("keep the method of a mode that is not ReSTIR", () => {
    const settings = {
      ...fogged,
      mode: "reference",
      restirMethod: "bdpt",
    } as const;
    expect(withFogMethod(settings)).toBe(settings);
  });

  it("restart accumulation when changed", () => {
    for (const change of [
      { fogEnabled: true },
      { fogVisibilityMetres: 500 },
      { fogScaleHeightMetres: 50 },
      { fogScatterLimit: 16 },
    ]) {
      expect(
        requiresAccumulationReset(DEFAULT_SETTINGS, {
          ...DEFAULT_SETTINGS,
          ...change,
        }),
      ).toBe(true);
    }
  });
});
