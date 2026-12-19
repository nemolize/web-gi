import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import type { Medium, MediumComponent, SceneScale } from "@/gi/medium";
import {
  AEROSOL,
  AIR,
  CLEAR_MEDIUM,
  densityAt,
  FOG_PHASE_G,
  fogComponent,
  fogLayer,
  phaseValue,
  transmittance,
} from "@/gi/medium";

// Tolerances, set before running: optical depth 1e-6 relative; phase integral 1e-5.
const DEPTH_TOLERANCE = 1e-6;
const PHASE_TOLERANCE = 1e-5;
const STEPS = 200_000;

const SCALE: SceneScale = { metresPerUnit: 50, referenceHeight: 0.2 };

const FOG = fogLayer(200, 150);
const FOGGY: Medium = [...CLEAR_MEDIUM, FOG];

const profile = (component: MediumComponent, heightMetres: number): number =>
  heightMetres <= 0 ? 1 : Math.exp(-heightMetres / component.scaleHeightMetres);

const numericalDepth = (
  component: MediumComponent,
  startMetres: number,
  riseMetres: number,
  lengthMetres: number,
): number => {
  let sum = 0;
  for (let i = 0; i < STEPS; i++) {
    const along = (i + 0.5) / STEPS;
    sum += profile(component, startMetres + riseMetres * along);
  }
  return (sum * lengthMetres) / STEPS;
};

const numericalTransmittance = (
  medium: Medium,
  start: { x: number; y: number; z: number },
  direction: { x: number; y: number; z: number },
  length: number,
): readonly [number, number, number] => {
  const startMetres = (start.y - SCALE.referenceHeight) * SCALE.metresPerUnit;
  const lengthMetres = length * SCALE.metresPerUnit;
  let depth: readonly number[] = [0, 0, 0];
  for (const component of medium) {
    const integral = numericalDepth(
      component,
      startMetres,
      direction.y * lengthMetres,
      lengthMetres,
    );
    const sigma = [
      component.scattering.x + component.absorption.x,
      component.scattering.y + component.absorption.y,
      component.scattering.z + component.absorption.z,
    ];
    depth = depth.map(
      (total, channel) => total + (sigma[channel] ?? 0) * integral,
    );
  }
  const [x = NaN, y = NaN, z = NaN] = depth.map((total) => Math.exp(-total));
  return [x, y, z];
};

const along = (x: number, y: number, z: number) => {
  const norm = Math.hypot(x, y, z);
  return vec3(x / norm, y / norm, z / norm);
};

describe("transmittance", () => {
  const cases = [
    {
      name: "horizontal",
      start: vec3(0.3, 0.25, 0.4),
      direction: vec3(1, 0, 0),
      length: 12,
    },
    {
      name: "vertical, up through the fog",
      start: vec3(0.3, 0.2, 0.4),
      direction: vec3(0, 1, 0),
      length: 20,
    },
    {
      name: "vertical, down from above to below the reference height",
      start: vec3(0.3, 2, 0.4),
      direction: vec3(0, -1, 0),
      length: 12,
    },
    {
      name: "a hair above horizontal (cos of a right angle)",
      start: vec3(0.3, 0.25, 0.4),
      direction: vec3(1, 6.123e-17, 0),
      length: 12,
    },
    {
      name: "a hair below horizontal",
      start: vec3(0.3, 0.25, 0.4),
      direction: vec3(1, -1e-15, 0),
      length: 60,
    },
    {
      name: "oblique, entirely below the reference height",
      start: vec3(0.3, 0.1, 0.4),
      direction: along(1, -0.1, 0),
      length: 10,
    },
    {
      name: "oblique, climbing",
      start: vec3(0.3, 0.2, 0.4),
      direction: along(1, 0.06, 0.4),
      length: 30,
    },
    {
      name: "oblique, crossing the reference height downwards",
      start: vec3(0.3, 0.6, 0.4),
      direction: along(0.7, -0.2, 0.7),
      length: 15,
    },
  ];

  it.each(cases)(
    "matches numerical integration, $name, at a nonzero optical depth",
    ({ start, direction, length }) => {
      const actual = transmittance(FOGGY, SCALE, start, direction, length);
      const expected = numericalTransmittance(FOGGY, start, direction, length);
      const channels = [actual.x, actual.y, actual.z];
      channels.forEach((value, index) => {
        const exact = expected[index] ?? NaN;
        expect(-Math.log(exact)).toBeGreaterThan(0.05);
        expect(
          Math.abs(Math.log(value) - Math.log(exact)) / -Math.log(exact),
        ).toBeLessThan(DEPTH_TOLERANCE);
      });
    },
  );

  it("matches numerical integration for the clear atmosphere over a long climb", () => {
    const start = vec3(0.3, 0.2, 0.4);
    const direction = along(0.2, 1, 0.1);
    const length = 1000;
    const actual = transmittance(CLEAR_MEDIUM, SCALE, start, direction, length);
    const expected = numericalTransmittance(
      CLEAR_MEDIUM,
      start,
      direction,
      length,
    );
    [actual.x, actual.y, actual.z].forEach((value, index) => {
      const exact = expected[index] ?? NaN;
      expect(-Math.log(exact)).toBeGreaterThan(0.05);
      expect(
        Math.abs(Math.log(value) - Math.log(exact)) / -Math.log(exact),
      ).toBeLessThan(DEPTH_TOLERANCE);
    });
  });

  it("drops to 2 % over the fog's visibility at the reference height", () => {
    const visibility = 200 / SCALE.metresPerUnit;
    const atGround = transmittance(
      [FOG],
      SCALE,
      vec3(0, SCALE.referenceHeight, 0),
      vec3(1, 0, 0),
      visibility,
    );
    expect(atGround.x).toBeCloseTo(0.02, 3);
  });

  it("takes a direction of any length", () => {
    const unit = transmittance(
      FOGGY,
      SCALE,
      vec3(0, 0.3, 0),
      along(1, 0.3, 0),
      5,
    );
    const long = transmittance(
      FOGGY,
      SCALE,
      vec3(0, 0.3, 0),
      vec3(10, 3, 0),
      5,
    );
    expect(long.x).toBeCloseTo(unit.x, 12);
    expect(long.z).toBeCloseTo(unit.z, 12);
  });

  it("rejects a ray with no finite length or no direction", () => {
    const from = vec3(0, 0.3, 0);
    expect(() =>
      transmittance(FOGGY, SCALE, from, vec3(0, 1, 0), Infinity),
    ).toThrow(RangeError);
    expect(() => transmittance(FOGGY, SCALE, from, vec3(0, 0, 0), 1)).toThrow(
      RangeError,
    );
    expect(() => transmittance(FOGGY, SCALE, from, vec3(1, 0, 0), -5)).toThrow(
      RangeError,
    );
  });

  it("leaves a ray of no length untouched", () => {
    const result = transmittance(
      FOGGY,
      SCALE,
      vec3(0, 1, 0),
      vec3(0, -1, 0),
      0,
    );
    expect([result.x, result.y, result.z]).toEqual([1, 1, 1]);
  });
});

describe("density profile", () => {
  it("falls by 1/e per scale height above the reference height", () => {
    for (const component of [AIR, AEROSOL, FOG]) {
      const H = component.scaleHeightMetres;
      expect(densityAt(component, 0)).toBe(1);
      expect(densityAt(component, H)).toBeCloseTo(Math.exp(-1), 12);
      expect(densityAt(component, 3 * H)).toBeCloseTo(Math.exp(-3), 12);
    }
  });

  it("stays at its reference value below the reference height", () => {
    for (const component of [AIR, AEROSOL, FOG]) {
      expect(densityAt(component, -1)).toBe(1);
      expect(densityAt(component, -1e9)).toBe(1);
    }
  });

  it("rejects a fog layer that has no visibility or height", () => {
    expect(() => fogLayer(0, 100)).toThrow();
    expect(() => fogLayer(100, -1)).toThrow();
    expect(() => fogLayer(100, Infinity)).toThrow();
  });

  it("takes a declared extinction as it is, with the Koschmieder one for a visibility", () => {
    expect(fogLayer(200, 150)).toEqual(
      fogComponent({ extinctionPerMetre: 3.912 / 200, scaleHeightMetres: 150 }),
    );
    expect(
      fogComponent({ extinctionPerMetre: 0.01, scaleHeightMetres: 150 }).phase,
    ).toEqual({
      kind: "henyeyGreenstein",
      g: FOG_PHASE_G,
    });
  });

  it.each([
    { extinctionPerMetre: 0, scaleHeightMetres: 100 },
    { extinctionPerMetre: -1, scaleHeightMetres: 100 },
    { extinctionPerMetre: Infinity, scaleHeightMetres: 100 },
    { extinctionPerMetre: 0.01, scaleHeightMetres: 0 },
    { extinctionPerMetre: 0.01, scaleHeightMetres: Infinity },
    { extinctionPerMetre: NaN, scaleHeightMetres: 100 },
  ])("refuses the declaration %j", (fog) => {
    expect(() => fogComponent(fog)).toThrow(RangeError);
  });
});

describe("phase functions", () => {
  const sphereIntegral = (component: MediumComponent): number => {
    let sum = 0;
    for (let i = 0; i < STEPS; i++) {
      const cosTheta = -1 + (2 * (i + 0.5)) / STEPS;
      sum += phaseValue(component.phase, cosTheta);
    }
    return 2 * Math.PI * ((sum * 2) / STEPS);
  };

  it.each([AIR, AEROSOL, FOG])(
    "integrates to 1 over the sphere, $name",
    (component) => {
      expect(Math.abs(sphereIntegral(component) - 1)).toBeLessThan(
        PHASE_TOLERANCE,
      );
    },
  );

  it("scatters aerosols and fog forward, air symmetrically", () => {
    expect(phaseValue(AEROSOL.phase, 1)).toBeGreaterThan(
      phaseValue(AEROSOL.phase, -1),
    );
    expect(phaseValue(FOG.phase, 1)).toBeGreaterThan(
      phaseValue(AEROSOL.phase, 1),
    );
    expect(phaseValue(AIR.phase, 0.4)).toBeCloseTo(
      phaseValue(AIR.phase, -0.4),
      12,
    );
  });
});
