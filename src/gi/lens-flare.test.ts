import { describe, expect, it } from "vitest";

import {
  APERTURE_F_NUMBER,
  aperturePsf,
  boxedSincSquared,
  edgeAngle,
  edgeSoftness,
  FLARE_CUTOFF,
  ghostCoverage,
  ghostDistance,
  pupilRadius,
  SENSOR_HEIGHT,
  SINE_INTEGRAL_SERIES_FROM,
  sineIntegral,
  type Vec2,
  WAVELENGTH_BLUE,
  WAVELENGTH_GREEN,
  WAVELENGTH_RED,
} from "@/gi/lens-flare";
import { exactPolygonPsf } from "@/gi/lens-flare.test-helper";
import {
  activeLensFlareBlades,
  DEFAULT_LENS_FLARE_BLADES,
  LENS_FLARE_BLADES,
  LENS_FLARE_BLADES_SHIFT,
  type LensFlareBlades,
} from "@/gi/settings";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import lensFlareWgsl from "@/gi/shaders/lens-flare.wgsl?raw";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const TAN_HALF_FOV = Math.tan(Math.PI / 6);
const PIXEL_ANGLE = (2 * TAN_HALF_FOV) / 1080;
const PUPIL = pupilRadius(TAN_HALF_FOV);

const polar = (radius: number, angle: number): Vec2 => [
  radius * Math.cos(angle),
  radius * Math.sin(angle),
];

const psfAt = (blades: LensFlareBlades, theta: Vec2): number =>
  aperturePsf(blades, theta, WAVELENGTH_GREEN, PUPIL, PIXEL_ANGLE, 0);

describe("the WGSL constants the flare mirror pins", () => {
  it.each([
    ["SENSOR_HEIGHT", SENSOR_HEIGHT],
    ["APERTURE_F_NUMBER", APERTURE_F_NUMBER],
    ["WAVELENGTH_RED", WAVELENGTH_RED],
    ["WAVELENGTH_GREEN", WAVELENGTH_GREEN],
    ["WAVELENGTH_BLUE", WAVELENGTH_BLUE],
    ["SINE_INTEGRAL_SERIES_FROM", SINE_INTEGRAL_SERIES_FROM],
  ])("%s", (name, value) => {
    expect(wgslConstant(lensFlareWgsl, name)).toBe(value);
  });

  it("LENS_FLARE_BLADES_SHIFT", () => {
    expect(wgslConstant(commonWgsl, "LENS_FLARE_BLADES_SHIFT")).toBe(
      LENS_FLARE_BLADES_SHIFT,
    );
  });

  it("mirrors the cutoff expression", () => {
    expect(lensFlareWgsl).toContain(
      "const FLARE_CUTOFF: f32 = 0.5 / (255.0 * 12.92);",
    );
    expect(FLARE_CUTOFF).toBeCloseTo(1.518e-4, 7);
  });
});

describe("the blade list", () => {
  it("offers a circle and 3 to 12 blades, defaulting to a circle", () => {
    expect(LENS_FLARE_BLADES).toEqual([0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(DEFAULT_LENS_FLARE_BLADES).toBe(0);
  });

  it("falls back to the default outside the list", () => {
    for (const bad of [1, 2, 13, -1, 6.5, Number.NaN]) {
      expect(activeLensFlareBlades(bad)).toBe(DEFAULT_LENS_FLARE_BLADES);
    }
    for (const good of LENS_FLARE_BLADES) {
      expect(activeLensFlareBlades(good)).toBe(good);
    }
  });
});

describe("the sine integral", () => {
  it("matches numerical integration of sin(t) / t", () => {
    const integrate = (z: number): number => {
      const steps = 20000;
      const dt = z / steps;
      let total = 0;
      for (let i = 0; i < steps; i++) {
        const a = i * dt;
        const b = a + dt;
        const f = (t: number) => (t === 0 ? 1 : Math.sin(t) / t);
        total += (dt / 6) * (f(a) + 4 * f((a + b) / 2) + f(b));
      }
      return total;
    };
    for (const z of [0.2, 0.9, 1, 1.5, 3, 7, 15, 19.9, 21, 40]) {
      expect(sineIntegral(z)).toBeCloseTo(integrate(z), 5);
    }
  });
});

describe("the pixel-averaged transverse profile", () => {
  it("reduces to sinc squared for a narrow pixel and conserves the area for a wide one", () => {
    expect(boxedSincSquared(0.7, 0.01)).toBeCloseTo(
      (Math.sin(0.7) / 0.7) ** 2,
      6,
    );
    expect(boxedSincSquared(0, 0.01)).toBe(1);
    const h = 400;
    const total = boxedSincSquared(0, h) * 2 * h;
    expect(total).toBeCloseTo(Math.PI, 2);
  });
});

describe("the transverse profile at a pixel edge", () => {
  it("stays finite where a pixel edge sits exactly on the spike's axis", () => {
    for (const h of [0.5, 4, 400]) {
      expect(Number.isFinite(boxedSincSquared(h, h))).toBe(true);
      expect(Number.isFinite(boxedSincSquared(-h, h))).toBe(true);
    }
    expect(boxedSincSquared(0, 4)).toBeCloseTo(boxedSincSquared(1e-9, 4), 6);
  });
});

describe("the aperture's diffraction spikes", () => {
  const peaksAround = (blades: LensFlareBlades): number[] => {
    const samples = 3600;
    const radius = 0.03;
    const values = Array.from({ length: samples }, (_, i) =>
      psfAt(blades, polar(radius, (2 * Math.PI * i) / samples)),
    );
    const top = Math.max(...values);
    const bright = values.map((value) => value > 0.3 * top);
    const start = bright.indexOf(false);
    const found: number[] = [];
    let first = -1;
    for (let step = 1; step <= samples; step++) {
      const i = (start + step) % samples;
      if (bright[i] === true && first < 0) first = step;
      if (bright[i] !== true && first >= 0) {
        const middle = (first + step - 1) / 2;
        found.push(
          ((360 * (((start + middle) % samples) + samples)) % samples) /
            samples,
        );
        first = -1;
      }
    }
    return found;
  };

  it.each([3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const)(
    "%i blades: N spikes when even, 2N when odd, each perpendicular to an edge",
    (blades) => {
      const spikes = peaksAround(blades);
      expect(spikes).toHaveLength(blades % 2 === 0 ? blades : 2 * blades);
      const normals = Array.from(
        { length: blades },
        (_, edge) => (edgeAngle(blades, edge) * 180) / Math.PI,
      ).flatMap((angle) => [angle, angle + 180]);
      for (const spike of spikes) {
        const nearest = Math.min(
          ...normals.map((angle) => {
            const gap = Math.abs(((((spike - angle) % 360) + 540) % 360) - 180);
            return gap;
          }),
        );
        expect(nearest).toBeLessThan(1);
      }
    },
  );

  it("a circle has no spikes: its pattern is the same in every direction", () => {
    const around = Array.from({ length: 36 }, (_, i) =>
      psfAt(0, polar(0.03, (2 * Math.PI * i) / 36)),
    );
    expect(Math.max(...around) / Math.min(...around)).toBeCloseTo(1, 9);
  });
});

describe("the closed form against the exact diffraction integral", () => {
  it("the pixel-averaged envelope matches the coherent pattern averaged over a pixel", () => {
    const blades = 6;
    const wavelength = WAVELENGTH_GREEN;
    const pixel = 24 * (wavelength / (2 * PUPIL));
    const grid = 96;
    for (const [radius, angle] of [
      [0.15, 0.2],
      [0.15, 0.5],
      [0.2, 1.0471975511965976],
      [0.1, 1.0471975511965976],
    ] as const) {
      const centre = polar(radius, angle);
      let total = 0;
      for (let ix = 0; ix < grid; ix++) {
        for (let iy = 0; iy < grid; iy++) {
          const point: Vec2 = [
            centre[0] + ((ix + 0.5) / grid - 0.5) * pixel,
            centre[1] + ((iy + 0.5) / grid - 0.5) * pixel,
          ];
          total += exactPolygonPsf(blades, point, wavelength, PUPIL);
        }
      }
      const ratio =
        aperturePsf(blades, centre, wavelength, PUPIL, pixel, 0) /
        (total / (grid * grid));
      expect(ratio).toBeGreaterThan(0.8);
      expect(ratio).toBeLessThan(1.25);
    }
  });

  it("the exact pattern's total energy is one: the PSF integrates to the aperture's area", () => {
    const wavelength = WAVELENGTH_GREEN;
    const limit = 12 * (wavelength / PUPIL);
    const steps = 192;
    const cell = (2 * limit) / steps;
    let total = 0;
    for (let ix = 0; ix < steps; ix++) {
      for (let iy = 0; iy < steps; iy++) {
        const point: Vec2 = [
          -limit + (ix + 0.5) * cell,
          -limit + (iy + 0.5) * cell,
        ];
        total += exactPolygonPsf(6, point, wavelength, PUPIL) * cell * cell;
      }
    }
    expect(total).toBeGreaterThan(0.93);
    expect(total).toBeLessThan(1.05);
  });
});

describe("the sun's disc blurs the spikes and the ghost edges", () => {
  const SUN_RADIUS = 0.0046;
  const across = (blades: LensFlareBlades, sourceRadius: number): number[] =>
    Array.from({ length: 4001 }, (_, i) =>
      aperturePsf(
        blades,
        [0.1, (i - 2000) * PIXEL_ANGLE * 0.05],
        WAVELENGTH_GREEN,
        PUPIL,
        PIXEL_ANGLE,
        sourceRadius,
      ),
    );

  it("widens a spike across its axis without changing the energy it carries", () => {
    const point = across(4, 0);
    const disc = across(4, SUN_RADIUS);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    expect(sum(disc) / sum(point)).toBeCloseTo(1, 1);
    expect(Math.max(...disc)).toBeLessThan(0.3 * Math.max(...point));
    const half = (values: number[]) =>
      values.filter((v) => v > Math.max(...values) / 2).length;
    expect(half(disc)).toBeGreaterThan(5 * half(point));
  });

  it("softens a ghost's edge in proportion to |1 - k|, and leaves a pixel's width as the floor", () => {
    const pixel = 0.5 / 1080;
    expect(edgeSoftness(pixel, 0)).toBe(pixel);
    expect(edgeSoftness(0, 0.018)).toBeCloseTo(2 * edgeSoftness(0, 0.009), 9);
    expect(ghostCoverage(0, 0.01)).toBe(0.5);
    expect(ghostCoverage(-0.02, 0.01)).toBe(1);
    expect(ghostCoverage(0.02, 0.01)).toBe(0);
    expect(ghostCoverage(0.005, 0.01)).toBeCloseTo(0.25, 9);
  });
});

describe("the ghost outline", () => {
  it.each(LENS_FLARE_BLADES)(
    "%i blades: encloses the area of a Gaussian of the same size",
    (blades) => {
      const size = 0.09;
      const cells = 800;
      const half = 0.4;
      let inside = 0;
      for (let ix = 0; ix < cells; ix++) {
        for (let iy = 0; iy < cells; iy++) {
          const point: Vec2 = [
            -half + ((ix + 0.5) / cells) * 2 * half,
            -half + ((iy + 0.5) / cells) * 2 * half,
          ];
          if (ghostDistance(blades, point, size) <= 0) inside++;
        }
      }
      const area = inside * ((2 * half) / cells) ** 2;
      expect(area / (Math.PI * size * size)).toBeCloseTo(1, 1);
    },
  );
});
