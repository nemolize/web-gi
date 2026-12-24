import { describe, expect, it } from "vitest";

import {
  atmosphereModel,
  depthToTopExact,
  depthToTopFromTable,
  GROUND_RADIUS_M,
  irradianceAtGround,
  skyRadianceAt,
  SOLAR_IRRADIANCE,
  visibleDiscFraction,
} from "@/gi/atmosphere";
import { SUN_DISC } from "@/gi/celestial";
import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";
import { CLEAR_MEDIUM, transmittance } from "@/gi/medium";
import { sunDirection } from "@/gi/scene";
import { skyRadianceFromTable, skyTable } from "@/gi/sky-table";

const model = atmosphereModel();
const RAD = Math.PI / 180;
const SUN_RADIUS_DEG = SUN_DISC.angularRadius / RAD;
const ELEVATIONS = [-20, -12, -6, -3, 0, 1, 3, 10, 30, 60, 90] as const;

const luminance = (v: Vec3): number =>
  0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;

const zenith = (sunElevation: number, options = {}): Vec3 =>
  skyRadianceAt(model, sunElevation, Math.PI / 2, 0, options);

describe("the sun's irradiance at the ground", () => {
  it("is the incident irradiance attenuated once, as the medium's own transmittance says", () => {
    const metres = 250_000;
    const flat = transmittance(
      CLEAR_MEDIUM,
      { metresPerUnit: 1, referenceHeight: 0 },
      vec3(0, 0, 0),
      vec3(0, 1, 0),
      metres,
    );
    const overhead = irradianceAtGround(model, 90, SUN_DISC.angularRadius);
    expect(overhead.x / SOLAR_IRRADIANCE.x).toBeCloseTo(flat.x, 2);
    expect(overhead.y / SOLAR_IRRADIANCE.y).toBeCloseTo(flat.y, 2);
    expect(overhead.z / SOLAR_IRRADIANCE.z).toBeCloseTo(flat.z, 2);
  });

  it("scales with the incident irradiance and with nothing else", () => {
    const base = irradianceAtGround(
      model,
      30,
      SUN_DISC.angularRadius,
      vec3(1, 2, 3),
    );
    const doubled = irradianceAtGround(
      model,
      30,
      SUN_DISC.angularRadius,
      vec3(2, 4, 6),
    );
    expect(doubled.x).toBeCloseTo(2 * base.x, 12);
    expect(doubled.z).toBeCloseTo(2 * base.z, 12);
  });

  it("reddens as the sun sinks, and never turns bluer", () => {
    let previous = 0;
    for (const elevation of [90, 60, 30, 10, 5, 3, 1, 0.5]) {
      const sun = irradianceAtGround(model, elevation, SUN_DISC.angularRadius);
      const redness = sun.x / sun.z;
      expect(redness).toBeGreaterThan(previous);
      previous = redness;
    }
    const high = irradianceAtGround(model, 60, SUN_DISC.angularRadius);
    const low = irradianceAtGround(model, 3, SUN_DISC.angularRadius);
    expect(low.x / low.z).toBeGreaterThan(5 * (high.x / high.z));
  });

  it("is continuous through the horizon and gone once the disc is below it", () => {
    let previous = 0;
    for (let elevation = -1; elevation <= 10; elevation += 0.05) {
      const green = irradianceAtGround(
        model,
        elevation,
        SUN_DISC.angularRadius,
      ).y;
      expect(green).toBeGreaterThanOrEqual(previous - 1e-12);
      expect(green - previous).toBeLessThan(0.05);
      previous = green;
    }
    expect(
      irradianceAtGround(model, -SUN_RADIUS_DEG - 0.01, SUN_DISC.angularRadius),
    ).toEqual(vec3(0, 0, 0));
    expect(
      visibleDiscFraction(SUN_RADIUS_DEG, SUN_DISC.angularRadius),
    ).toBeCloseTo(1, 12);
    expect(visibleDiscFraction(0, SUN_DISC.angularRadius)).toBeCloseTo(0.5, 12);
    expect(
      visibleDiscFraction(-SUN_RADIUS_DEG, SUN_DISC.angularRadius),
    ).toBeCloseTo(0, 12);
  });
});

describe("the optical depth table", () => {
  it("matches a direct integral from the ground and from altitude, as far as the sun can be seen", () => {
    for (const height of [0, 1_000, 8_000, 30_000, 70_000]) {
      for (const mu of [1, 0.5, 0.1, 0.02]) {
        const r = GROUND_RADIUS_M + height;
        const table = depthToTopFromTable(model, r, mu);
        const exact = depthToTopExact(model, r, mu);
        for (const channel of ["x", "y", "z"] as const) {
          expect(Math.abs(table[channel] - exact[channel])).toBeLessThan(
            0.01 * exact[channel] + 1e-4,
          );
        }
      }
    }
  });
});

describe("the sky", () => {
  it("is blue overhead at noon", () => {
    const sky = zenith(60);
    expect(sky.z).toBeGreaterThan(sky.y);
    expect(sky.y).toBeGreaterThan(sky.x);
  });

  it("is finite and not negative in every direction at every supported sun elevation", () => {
    for (const elevation of ELEVATIONS) {
      const table = skyTable(model, elevation);
      expect(table.every((value) => Number.isFinite(value) && value >= 0)).toBe(
        true,
      );
    }
  });

  it("dims monotonically from the horizon crossing to deep night", () => {
    let previous = Infinity;
    for (const elevation of [20, 10, 5, 2, 0, -2, -4, -6, -9, -12, -16, -20]) {
      const brightness = luminance(zenith(elevation));
      expect(brightness).toBeGreaterThan(0);
      expect(brightness).toBeLessThan(previous);
      previous = brightness;
    }
  });

  it("keeps a twilight glow after the sun has set, and a faint one even at -20 degrees", () => {
    const noon = luminance(zenith(60));
    const civil = luminance(zenith(-6));
    expect(civil).toBeGreaterThan(1e-5 * noon);
    expect(civil).toBeLessThan(1e-2 * noon);
    expect(luminance(zenith(-20))).toBeGreaterThan(0);
    expect(luminance(zenith(-20))).toBeLessThan(1e-6 * noon);
  });

  it("is redder around a low sun than around a high one, and brightest near the sun", () => {
    const glow = (sunElevation: number): Vec3 =>
      skyRadianceAt(model, sunElevation, sunElevation * RAD + 0.05, 0.1);
    const low = glow(3);
    const high = glow(60);
    expect(low.x / low.z).toBeGreaterThan(2 * (high.x / high.z));
    const near = skyRadianceAt(model, 30, 30 * RAD + 0.1, 0);
    const away = skyRadianceAt(model, 30, 30 * RAD + 0.1, Math.PI);
    expect(luminance(near)).toBeGreaterThan(luminance(away));
  });

  it("is brighter at the horizon than overhead, and reddens towards it at sunset", () => {
    const horizon = skyRadianceAt(model, 45, 0.5 * RAD, Math.PI);
    expect(luminance(horizon)).toBeGreaterThan(luminance(zenith(45)));
    const sunset = skyRadianceAt(model, 2, 3 * RAD, 0.3);
    expect(sunset.x).toBeGreaterThan(sunset.z);
  });

  it("includes multiple scattering: more light everywhere, most where the sun cannot reach directly", () => {
    const single = zenith(60, { multipleScattering: false });
    const full = zenith(60);
    expect(full.z / single.z).toBeGreaterThan(1.03);
    expect(full.z / single.z).toBeLessThan(2);
    for (const elevation of [0, 20, 70]) {
      for (const azimuth of [0.2, 1.5, 3]) {
        const a = skyRadianceAt(model, 30, elevation * RAD, azimuth, {
          multipleScattering: false,
        });
        const b = skyRadianceAt(model, 30, elevation * RAD, azimuth);
        expect(b.x).toBeGreaterThan(a.x);
        expect(b.z).toBeGreaterThan(a.z);
      }
    }
    const shadowed = zenith(-8, { multipleScattering: false });
    expect(luminance(zenith(-8))).toBeGreaterThan(luminance(shadowed));
  });

  it("is read back from its table within a few per cent of the integral", () => {
    for (const elevation of [-6, 0, 3, 20, 60, 90]) {
      const table = skyTable(model, elevation);
      const toSun = sunDirection(0, elevation);
      for (const view of [0.5, 2, 8, 25, 60]) {
        for (const azimuth of [0, 15, 60, 120, 180]) {
          const e = view * RAD;
          const a = azimuth * RAD;
          const exact = skyRadianceAt(model, elevation, e, a, {
            exactSunDepth: true,
            steps: 192,
          });
          const dir = vec3(
            Math.cos(e) * Math.sin(a),
            Math.sin(e),
            Math.cos(e) * Math.cos(a),
          );
          const read = skyRadianceFromTable(table, dir, toSun);
          expect(Math.abs(read.y - exact.y)).toBeLessThan(0.03 * exact.y);
        }
      }
    }
  });

  it("looks the same from every azimuth when the sun is overhead, and treats below-horizon views as the horizon", () => {
    const table = skyTable(model, 90);
    const toSun = sunDirection(0, 90);
    const a = skyRadianceFromTable(table, vec3(1, 0.3, 0), toSun);
    const b = skyRadianceFromTable(table, vec3(0, 0.3, 1), toSun);
    expect(a.y / b.y).toBeCloseTo(1, 1);
    const level = skyRadianceFromTable(table, vec3(0, 0, 1), toSun);
    const below = skyRadianceFromTable(table, vec3(0, -0.5, 1), toSun);
    expect(below).toEqual(level);
  });
});
