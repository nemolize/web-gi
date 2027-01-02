import { describe, expect, it } from "vitest";

import {
  aperturePsf,
  CORE_HALF_WIDTH,
  coreEnergy,
  pupilRadius,
  scatteredShare,
  type Scratch,
  SCRATCH_PATH_DIFFERENCE,
  scratchedPsf,
  SCRATCHES,
  streakPsf,
  type Vec2,
  WAVELENGTH_BLUE,
  WAVELENGTH_GREEN,
  WAVELENGTH_RED,
} from "@/gi/lens-flare";
import { LENS_FLARE_BLADES, type LensFlareBlades } from "@/gi/settings";
import lensFlareWgsl from "@/gi/shaders/lens-flare.wgsl?raw";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const SUN_RADIUS = 0.00465;
const HEIGHT = 1080;

const lensAt = (fovDegrees: number) => {
  const tanHalfFov = Math.tan((fovDegrees * Math.PI) / 360);
  return {
    pupil: pupilRadius(tanHalfFov),
    pixelAngle: (2 * tanHalfFov) / HEIGHT,
  };
};

describe("the WGSL scratches the mirror pins", () => {
  it("lists the same scratches", () => {
    const listed = [
      ...lensFlareWgsl.matchAll(
        /^ {2}vec3f\(([\d.]+), ([\d.]+), ([\d.e-]+)\),$/gm,
      ),
    ].map(([, angle, length, width]) => ({
      angle: Number(angle),
      length: Number(length),
      width: Number(width),
    }));
    expect(listed).toEqual(SCRATCHES);
    expect(lensFlareWgsl).toContain(
      `const SCRATCH_COUNT: u32 = ${String(SCRATCHES.length)}u;`,
    );
  });

  it("uses the same groove depth and central region", () => {
    expect(wgslConstant(lensFlareWgsl, "SCRATCH_PATH_DIFFERENCE")).toBe(
      SCRATCH_PATH_DIFFERENCE,
    );
    expect(lensFlareWgsl).toContain(
      `const CORE_HALF_WIDTH: i32 = ${String(CORE_HALF_WIDTH)};`,
    );
  });
});

describe("a single straight scratch", () => {
  const RING = 0.05;

  const streakDirection = (angle: number): number => {
    const { pupil, pixelAngle } = lensAt(29);
    const scratch: Scratch = { angle, length: 0.34, width: 4e-6 };
    let best = 0;
    let top = 0;
    for (let tenth = 0; tenth < 1800; tenth++) {
      const direction = (tenth / 10) * (Math.PI / 180);
      const value = streakPsf(
        [RING * Math.cos(direction), RING * Math.sin(direction)],
        WAVELENGTH_GREEN,
        pupil,
        pixelAngle,
        SUN_RADIUS,
        [scratch],
      );
      if (value > top) {
        top = value;
        best = tenth / 10;
      }
    }
    return best;
  };

  const apart = (a: number, b: number): number =>
    Math.abs(((((a - b) % 180) + 270) % 180) - 90);

  it.each([0, 37, 90, 141])(
    "at %i degrees draws its streak perpendicular to itself, so turning it turns the streak",
    (angle) => {
      expect(apart(streakDirection(angle), angle + 90)).toBeLessThan(2);
    },
  );
});

describe("skipping the scratches that cannot show", () => {
  it.each([29, 62])(
    "at %i degrees drops only less than the threshold, and keeps the streaks",
    (fov) => {
      const { pupil, pixelAngle } = lensAt(fov);
      const value = (theta: Vec2, negligible: number) =>
        streakPsf(
          theta,
          WAVELENGTH_GREEN,
          pupil,
          pixelAngle,
          SUN_RADIUS,
          SCRATCHES,
          negligible,
        );
      const ring = Array.from({ length: 3600 }, (_, i): Vec2 => {
        const angle = (i / 3600) * 2 * Math.PI;
        return [0.05 * Math.cos(angle), 0.05 * Math.sin(angle)];
      });
      const top = Math.max(...ring.map((theta) => value(theta, 0)));
      const negligible = top / 1000;
      for (const theta of ring) {
        const dropped = value(theta, 0) - value(theta, negligible);
        expect(dropped).toBeLessThanOrEqual(SCRATCHES.length * negligible);
      }
      const kept = Math.max(...ring.map((theta) => value(theta, negligible)));
      expect(kept).toBeGreaterThan(top - SCRATCHES.length * negligible);
    },
  );
});

const overFrame = (
  pixelAngle: number,
  source: Vec2,
  halfPixels: number,
  density: (delta: Vec2) => number,
): number => {
  let total = 0;
  for (let y = -halfPixels; y < halfPixels; y++) {
    for (let x = -halfPixels; x < halfPixels; x++) {
      total += density([
        Math.floor(source[0]) + x + 0.5 - source[0],
        Math.floor(source[1]) + y + 0.5 - source[1],
      ]);
    }
  }
  return total * pixelAngle * pixelAngle;
};

describe("the energy the scratches scatter", () => {
  it.each([
    [6, 29, [0, 0]],
    [6, 29, [0.5, 0.5]],
    [0, 29, [0.2, 0.7]],
    [12, 62, [0.5, 0.5]],
    [3, 62, [0.9, 0.1]],
  ] as const)(
    "%i blades at %i degrees, source at %o: comes out of the clean pattern",
    (blades, fov, source) => {
      const { pupil, pixelAngle } = lensAt(fov);
      const core = coreEnergy(
        blades,
        source,
        WAVELENGTH_GREEN,
        pupil,
        pixelAngle,
        SUN_RADIUS,
      );
      const share = scatteredShare(blades, WAVELENGTH_GREEN, pupil);
      const difference = overFrame(
        pixelAngle,
        source,
        800,
        (delta) =>
          scratchedPsf(
            blades,
            delta,
            WAVELENGTH_GREEN,
            pupil,
            pixelAngle,
            SUN_RADIUS,
            core,
          ) -
          aperturePsf(
            blades,
            [delta[0] * pixelAngle, delta[1] * pixelAngle],
            WAVELENGTH_GREEN,
            pupil,
            pixelAngle,
            SUN_RADIUS,
          ),
      );
      // Includes the little of the streaks' tails that falls outside this frame.
      expect(Math.abs(difference) / share).toBeLessThan(0.05);
    },
    60_000,
  );

  it("never takes more from a central pixel than it holds", () => {
    const smallest = Math.min(
      ...LENS_FLARE_BLADES.flatMap((blades: LensFlareBlades) =>
        [1, 29, 62, 120].flatMap((fov) => {
          const { pupil, pixelAngle } = lensAt(fov);
          return [WAVELENGTH_RED, WAVELENGTH_GREEN, WAVELENGTH_BLUE].flatMap(
            (wavelength) =>
              (
                [
                  [0, 0],
                  [0.5, 0.5],
                ] as const
              ).map(
                (source) =>
                  coreEnergy(
                    blades,
                    source,
                    wavelength,
                    pupil,
                    pixelAngle,
                    SUN_RADIUS,
                  ) / scatteredShare(blades, wavelength, pupil),
              ),
          );
        }),
      ),
    );
    expect(smallest).toBeGreaterThan(1);
  });

  it("is a small share that a phase groove moves without absorbing", () => {
    const { pupil } = lensAt(29);
    const share = scatteredShare(6, WAVELENGTH_GREEN, pupil);
    expect(share).toBeGreaterThan(1e-4);
    expect(share).toBeLessThan(1e-3);
    expect(scatteredShare(6, WAVELENGTH_GREEN, pupil, [])).toBe(0);
  });
});
