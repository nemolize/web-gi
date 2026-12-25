import { describe, expect, it } from "vitest";

import { cameraBasis, DEFAULT_CAMERA, primaryRayDirection } from "@/gi/camera";
import { SUN_DISC } from "@/gi/celestial";
import type { Vec3 } from "@/gi/math";
import { dot } from "@/gi/math";
import {
  type Frame,
  frameAt,
  hourAtElevation,
} from "@/gi/outdoor-frame.test-helper";
import { skyAt, UNIT } from "@/gi/outdoor-frame.test-helper";
import { SUN_DISC_MAX, sunDiscProfile } from "@/gi/tone";
import {
  linearToSrgb,
  luminanceOf,
  type MeterSample,
  srgbToLinear,
  targetExposure,
} from "@/gi/tone";
import {
  DISPLAY_BLACK,
  DISPLAY_WHITE,
  displayLuminanceOf,
  highlightShoulder,
  SCREEN_BLACK,
  thresholdAt,
  type ToneCurve,
  toneCurveOf,
  toneMapRgb,
} from "@/gi/tone-map";
import { easeToneCurve } from "@/gi/tone-map";

const curveOf = (radiances: readonly number[]): ToneCurve => {
  const curve = toneCurveOf(
    radiances.map((radiance) => ({ luminance: radiance * UNIT, weight: 1 })),
  );
  if (curve === null) throw new Error("no samples");
  return curve;
};

const displayCode = (radiance: number, curve: ToneCurve): number =>
  Math.round(
    linearToSrgb(
      toneMapRgb([radiance * UNIT, radiance * UNIT, radiance * UNIT], curve)[0],
    ) * 255,
  );

describe("the tone reproduction operator", () => {
  const spread = (lowExponent: number, highExponent: number) =>
    Array.from(
      { length: 2000 },
      (_, i) => 10 ** (lowExponent + ((highExponent - lowExponent) * i) / 1999),
    );

  it("joins the pieces of the threshold fit", () => {
    for (const boundary of [-3.94, -1.44, -0.0184, 1.9]) {
      const below = thresholdAt(10 ** (boundary - 1e-9));
      const above = thresholdAt(10 ** (boundary + 1e-9));
      expect(above / below).toBeCloseTo(1, 1);
    }
  });

  it.each([
    // The third figure is the top of the curve: a night stops short of the white.
    [-3, 0, 29.77],
    [0, 4, DISPLAY_WHITE],
    [2, 8, DISPLAY_WHITE],
  ])(
    "rises monotonically from a dark floor over 1e%d to 1e%d cd/m2",
    (low, high, top) => {
      const curve = curveOf(spread(low, high).map((y) => y / UNIT));
      let previous = 0;
      for (const y of spread(low, high)) {
        const shown = displayLuminanceOf(curve, y);
        expect(shown).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = shown;
      }
      const darkest = displayLuminanceOf(curve, 10 ** low);
      expect(darkest).toBeGreaterThan(SCREEN_BLACK);
      expect(darkest).toBeLessThanOrEqual(DISPLAY_BLACK + 1e-9);
      expect(previous).toBeCloseTo(top, 2);
    },
  );

  it("never shows more contrast than the scene has where the viewer sees it", () => {
    const luminances = [...spread(2, 3), ...spread(2.4, 2.5), ...spread(5, 6)];
    const curve = curveOf(luminances.map((y) => y / UNIT));
    for (const y of [200, 280, 500]) {
      const slope =
        Math.log(
          displayLuminanceOf(curve, y * 1.2) / displayLuminanceOf(curve, y),
        ) / Math.log(1.2);
      const shown = displayLuminanceOf(curve, y);
      const visible = thresholdAt(shown) / shown / (thresholdAt(y) / y);
      expect(slope).toBeLessThan(visible * 1.05);
    }
  });

  it("rolls the bright cluster of a room with a window off up to its top", () => {
    const curve = curveOf(
      [
        ...spread(Math.log10(200), Math.log10(400)),
        ...spread(Math.log10(8000), Math.log10(12000)),
      ].map((y) => y / UNIT),
    );
    expect(displayLuminanceOf(curve, 8000)).toBeLessThan(DISPLAY_WHITE - 10);
    expect(displayLuminanceOf(curve, 12000)).toBeCloseTo(DISPLAY_WHITE, 6);
  });

  it("takes the top of the roll-off from a source the cell means miss", () => {
    const samples = spread(-2.4, -1.8).map((luminance) => ({
      luminance,
      weight: 1,
    }));
    const curve = toneCurveOf(
      [...samples, { luminance: 120, weight: 1 }],
      2500,
    );
    if (curve === null) throw new Error("no curve");
    expect(displayLuminanceOf(curve, 120)).toBeLessThan(DISPLAY_WHITE - 10);
    expect(displayLuminanceOf(curve, 2500)).toBeCloseTo(DISPLAY_WHITE, 6);
  });

  it("keeps brightening above the brightest sample of a night", () => {
    const curve = curveOf(spread(-3, -1).map((y) => y / UNIT));
    const above = (y: number) => displayLuminanceOf(curve, y) - SCREEN_BLACK;
    expect(above(1) / above(0.1)).toBeCloseTo(10, 0);
    expect(displayLuminanceOf(curve, 1e4)).toBeCloseTo(DISPLAY_WHITE, 6);
  });

  it("keeps darkening below the darkest sample", () => {
    const curve = curveOf(
      spread(Math.log10(500), Math.log10(5000)).map((y) => y / UNIT),
    );
    const above = (y: number) => displayLuminanceOf(curve, y) - SCREEN_BLACK;
    expect(above(10) / above(100)).toBeCloseTo(0.1, 6);
    expect(above(1e-6)).toBeLessThan(1e-6);
  });

  it("scales a scene that fits the display without clipping it", () => {
    const curve = curveOf([100 / UNIT, 1000 / UNIT]);
    const ratio =
      displayLuminanceOf(curve, 1000) / displayLuminanceOf(curve, 100);
    expect(ratio).toBeCloseTo(10, 6);
  });

  it.each([
    // Lwa, display cd/m2 of Lwa: 0.2 + scale * Lwa, worked by hand from table 1 and eq. 11 of Krawczyk et al.
    [0.001, 0.449],
    [0.02, 0.961],
  ])("darkens a night of %d cd/m2", (level, shown) => {
    const curve = toneCurveOf([{ luminance: level, weight: 1 }]);
    if (curve === null) throw new Error("no curve");
    expect(displayLuminanceOf(curve, level)).toBeCloseTo(shown, 2);
    const [out] = toneMapRgb([level, level, level], curve);
    expect(out).toBeCloseTo((shown - 0.2) / 124.8, 4);
  });

  it("keeps the ground when the moon's disc comes into view", () => {
    const ground = spread(-2.4, -1.8).map((luminance) => ({
      luminance,
      weight: 1,
    }));
    const without = toneCurveOf(ground);
    const withMoon = toneCurveOf([...ground, { luminance: 120, weight: 1 }]);
    if (without === null || withMoon === null) throw new Error("no curve");
    for (const y of [0.005, 0.01, 0.015]) {
      expect(
        displayLuminanceOf(withMoon, y) / displayLuminanceOf(without, y),
      ).toBeCloseTo(1, 1);
    }
    expect(displayLuminanceOf(withMoon, 120)).toBeCloseTo(DISPLAY_WHITE, 6);
  });

  it("keeps a moonlit surface's colour", () => {
    const curve = toneCurveOf([
      { luminance: 0.001, weight: 1 },
      { luminance: 0.03, weight: 1 },
    ]);
    if (curve === null) throw new Error("no curve");
    const [r, g, b] = toneMapRgb([0.004, 0.012, 0.002], curve);
    expect(g / r).toBeCloseTo(3, 10);
    expect(r / b).toBeCloseTo(2, 10);
  });

  it("shows a moonlit scene darker than the same scene by day", () => {
    const sceneAt = (level: number) =>
      toneCurveOf([
        { luminance: level, weight: 1 },
        { luminance: 4 * level, weight: 1 },
      ]);
    const night = sceneAt(0.01);
    const day = sceneAt(3000);
    if (night === null || day === null) throw new Error("no curve");
    expect(displayLuminanceOf(night, 0.04)).toBeLessThan(
      displayLuminanceOf(day, 12000) / 2,
    );
    expect(displayLuminanceOf(day, 12000)).toBeCloseTo(
      Math.sqrt(DISPLAY_WHITE * DISPLAY_BLACK) * 2,
      6,
    );
  });
});

const codes = (rgb: readonly number[]) =>
  rgb.map((c) => Math.round(linearToSrgb(c) * 255));

const curveOfMeter = (samples: readonly MeterSample[]): ToneCurve => {
  const curve = toneCurveOf(
    samples.map(({ luminance, cosine }) => ({
      luminance: luminance * UNIT,
      weight: cosine ** 3,
    })),
  );
  if (curve === null) throw new Error("no samples");
  return curve;
};

describe("the low sun seen head on at 18:00", () => {
  const view = () => {
    const { toSun, sky } = skyAt(18);
    const camera = {
      ...DEFAULT_CAMERA,
      yaw: Math.atan2(-toSun.x, -toSun.z),
      pitch: 0,
    };
    const basis = cameraBasis(camera, 4 / 3);
    const GROUND_LUMINANCE = 0.11;
    const grid = 40;
    const samples: MeterSample[] = [];
    const upperSky: Vec3[] = [];
    for (let row = 0; row < grid; row++) {
      for (let column = 0; column < grid; column++) {
        const dir = primaryRayDirection(
          basis,
          ((column + 0.5) / grid) * 2 - 1,
          1 - ((row + 0.5) / grid) * 2,
        );
        const radiance = sky(dir);
        samples.push({
          luminance:
            dir.y < 0
              ? GROUND_LUMINANCE
              : luminanceOf(radiance.x, radiance.y, radiance.z),
          cosine: dot(dir, basis.forward),
        });
        const discCosine = dot(dir, toSun);
        if (row < grid / 2 && dir.y >= 0 && discCosine < SUN_DISC.cosRadius)
          upperSky.push(radiance);
      }
    }
    return { samples, upperSky, GROUND_LUMINANCE };
  };

  it("keeps the ground readable and leaves the sky coloured rather than white", () => {
    const { samples, upperSky, GROUND_LUMINANCE } = view();
    const curve = curveOfMeter(samples);
    const ground = displayCode(GROUND_LUMINANCE, curve);
    expect(ground).toBeGreaterThan(0);
    expect(ground).toBeLessThan(190);
    const washed = upperSky.filter((radiance) => {
      const out = codes(
        toneMapRgb(
          [radiance.x * UNIT, radiance.y * UNIT, radiance.z * UNIT],
          curve,
        ),
      );
      return (
        Math.min(...out) >= 230 && Math.max(...out) - Math.min(...out) <= 10
      );
    });
    expect(washed.length / upperSky.length).toBeLessThanOrEqual(0.05);
  });

  it("meters the same exposure when the frame is turned upside down", () => {
    const { samples } = view();
    const grid = 40;
    const flipped = samples.map((sample, index) => {
      const row = Math.floor(index / grid);
      const column = index % grid;
      const mirror = samples[(grid - 1 - row) * grid + column] ?? sample;
      return { luminance: mirror.luminance, cosine: sample.cosine };
    });
    expect(targetExposure(flipped)).toBeCloseTo(
      targetExposure(samples) ?? Number.NaN,
      9,
    );
  });
});

const displayedLuminance = (radiance: number, curve: ToneCurve): number => {
  const code = displayCode(radiance, curve) / 255;
  return srgbToLinear(code);
};

describe("automatic exposure on the outdoor scene", () => {
  const noon = frameAt(12);
  const dusk = frameAt(hourAtElevation(5));

  const meanGround = (frame: Frame, curve: ToneCurve): number =>
    frame.ground.reduce(
      (total, luminance) => total + displayedLuminance(luminance, curve),
      0,
    ) / frame.ground.length;
  const metered = (frame: Frame): ToneCurve => curveOfMeter(frame.all);

  it("premise: one exposure cannot serve both times of day", () => {
    const fixed = curveOf([1e-3, 30]);
    const ratio = meanGround(noon, fixed) / meanGround(dusk, fixed);
    expect(Math.max(ratio, 1 / ratio)).toBeGreaterThan(2);
  });

  it("keeps the ground above the display black at noon and at dusk", () => {
    expect(meanGround(noon, metered(noon))).toBeGreaterThan(0);
    expect(meanGround(dusk, metered(dusk))).toBeGreaterThan(0);
  });

  it("shows a sun disc whose profile falls towards its edge", () => {
    for (const hour of [12, hourAtElevation(5)]) {
      const { irradiance, sky, toSun } = skyAt(hour);
      const frame = frameAt(hour);
      const curve = metered(frame);
      const background = sky(toSun);
      const channels = [background.x, background.y, background.z];
      const code = (radius: number): number[] =>
        channels.map((base, channel) =>
          displayCode(
            base +
              Math.min(
                (irradiance[channel] ?? 0) / SUN_DISC.solidAngle,
                SUN_DISC_MAX,
              ) *
                sunDiscProfile(radius),
            curve,
          ),
        );
      const lumaCode = (radius: number): number => {
        const [r = 0, g = 0, b = 0] = code(radius);
        return luminanceOf(r, g, b);
      };
      expect(Math.max(...code(0))).toBeLessThanOrEqual(255);
      // At dusk the sky's own glow around the sun is nearly as bright as the
      // disc, so only the noon disc has room for a 5% fall within 0.9 R.
      if (hour === 12) {
        expect(lumaCode(0.9)).toBeLessThanOrEqual(lumaCode(0) * 0.95);
      }
      let previous = Infinity;
      for (let radius = 0; radius <= 1; radius += 0.02) {
        const value = lumaCode(radius);
        expect(value).toBeLessThanOrEqual(previous + 1);
        previous = value;
      }
    }
  });
});

const curve = (lnMin: number, value: number) => ({
  lnMin,
  lnMax: lnMin + 2,
  table: new Array<number>(101).fill(value),
});

describe("easing between tone curves", () => {
  it.each([
    ["light above the new range", [300, 3e4], [100, 8000], 3e4],
    ["dark below the new range", [100, 3e4], [1000, 3e4], 300],
  ])("follows %s without a dip", (_, before, after, y) => {
    const measured = ([low = 1, high = 1]: readonly number[]) =>
      curveOf(
        Array.from(
          { length: 401 },
          (_, i) => (low * (high / low) ** (i / 400)) / UNIT,
        ),
      );
    const to = measured(after);
    let shown = measured(before);
    let expected = Math.log(displayLuminanceOf(shown, y));
    const target = Math.log(displayLuminanceOf(to, y));
    for (let frame = 0; frame < 120; frame++) {
      shown = easeToneCurve(shown, to, 0.08);
      expected += (target - expected) * 0.08;
      expect(
        Math.abs(Math.log(displayLuminanceOf(shown, y)) - expected),
      ).toBeLessThan(0.04);
    }
    expect([shown.lnMin, shown.lnMax]).toEqual([to.lnMin, to.lnMax]);
  });

  it("eases light above the new curve's top from where it was", () => {
    // L -> min(4 + 60 L, 125), over a range that stops at e^-4 and over one that reaches e^5.
    const over = (lnMax: number) => ({
      lnMin: -6,
      lnMax,
      table: Array.from({ length: 101 }, (_, edge) =>
        Math.log(
          Math.min(4 + 60 * Math.exp(-6 + ((lnMax + 6) * edge) / 100), 125),
        ),
      ),
    });
    const eased = easeToneCurve(over(5), over(-4), 0.1);
    // At 1 cd/m2: 64 before, the new curve's top after, a tenth of the way in log.
    expect(displayLuminanceOf(eased, 1)).toBeCloseTo(
      64 ** 0.9 * (4 + 60 * Math.exp(-4)) ** 0.1,
      0,
    );
  });

  it("starts at the first curve, then moves part of the way to the next", () => {
    expect(easeToneCurve(null, curve(0, 1), 0.25)).toEqual(curve(0, 1));
    const eased = easeToneCurve(curve(4, 1), curve(4, 5), 0.25);
    expect([eased.lnMin, eased.lnMax]).toEqual([4, 6]);
    for (const value of eased.table) expect(value).toBeCloseTo(2, 10);
  });

  it("keeps a luminance both curves agree on while the range widens", () => {
    // One mapping, L -> 4 + 60 L cd/m2 up to the display's 125, over a night's range and over one with the moon in it.
    const over = (lnMin: number, lnMax: number) => ({
      lnMin,
      lnMax,
      table: Array.from({ length: 101 }, (_, edge) =>
        Math.log(
          Math.min(
            4 + 60 * Math.exp(lnMin + ((lnMax - lnMin) * edge) / 100),
            125,
          ),
        ),
      ),
    });
    const night = over(-6, -4);
    const moon = over(-6, 5);
    for (const [from, to] of [
      [night, moon],
      [moon, night],
    ] as const) {
      const eased = easeToneCurve(from, to, 0.1);
      expect(displayLuminanceOf(eased, Math.exp(-5))).toBeCloseTo(4.404, 2);
    }
  });
});

describe("the highlight shoulder", () => {
  it.each([
    [1140, 0.005],
    [1e5, 0.2],
    [3, 0.5],
  ])("spans black to a white of %d", (white, adapted) => {
    expect(highlightShoulder(0, white, adapted)).toBe(0);
    expect(highlightShoulder(white, white, adapted)).toBeCloseTo(1, 9);
    expect(highlightShoulder(1e-9, white, adapted) / 1e-9).toBeCloseTo(1, 6);
    let previous = 0;
    for (let i = 1; i <= 200; i++) {
      const shown = highlightShoulder(white ** (i / 200), white, adapted);
      expect(shown).toBeGreaterThanOrEqual(previous);
      previous = shown;
    }
  });

  it("stays linear when the scene fits", () => {
    expect(highlightShoulder(0.4, 0.8, 0.1)).toBe(0.4);
  });

  it("keeps the adaptation level within 1% where the top allows", () => {
    expect(highlightShoulder(0.005, 1140, 0.005) / 0.005).toBeCloseTo(0.99, 2);
  });
});
