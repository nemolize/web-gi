// CPU mirror of `shaders/lens-flare-scratches.wgsl`. Model: ADR 0029.

import {
  apertureArea,
  aperturePsf,
  boxedSincSquared,
  FLARE_CUTOFF,
  type Vec2,
} from "@/gi/lens-flare";
import { degToRad } from "@/gi/math";
import type { LensFlareBlades } from "@/gi/settings";

/** A straight scratch on the glass: a thin groove that shifts the phase of the light crossing it. */
export type Scratch = {
  /** Direction of the scratch in degrees, from screen right towards screen down. */
  readonly angleDeg: number;
  /** As a fraction of the pupil radius, so the scratch stays inside the stop at every field of view. */
  readonly length: number;
  /** In metres. */
  readonly width: number;
};

/** A deliberate bias, not a measured lens: see ADR 0029. */
export const SCRATCHES: readonly Scratch[] = [
  { angleDeg: 107, length: 0.34, width: 4e-6 },
  { angleDeg: 118, length: 0.2, width: 3e-6 },
  { angleDeg: 13, length: 0.14, width: 6e-6 },
];
/** Optical path added by a groove, in metres; as arbitrary as the scratches themselves. */
export const SCRATCH_PATH_DIFFERENCE = 1e-7;
export const CORE_HALF_WIDTH = 4;

export const scatteredShare = (
  blades: number,
  wavelength: number,
  pupil: number,
  scratches: readonly Scratch[] = SCRATCHES,
): number => {
  const covered = scratches.reduce(
    (sum, { length, width }) => sum + length * pupil * width,
    0,
  );
  const fill = covered / apertureArea(blades, pupil);
  const shift = Math.sin((Math.PI * SCRATCH_PATH_DIFFERENCE) / wavelength);
  return 4 * fill * (1 - fill) * shift * shift;
};

// Whole multiples of `step` tile the pixel rows, so the energy ignores where the streak falls between them.
const acrossStreak = (
  x: number,
  scale: number,
  step: number,
  sourceRadius: number,
): number => {
  const squared = 1 + (3 * sourceRadius * sourceRadius) / (step * step);
  const whole = Math.floor(Math.sqrt(squared));
  const blend = (squared - whole * whole) / (2 * whole + 1);
  const half = 0.5 * scale * step;
  return (
    (1 - blend) * boxedSincSquared(x, whole * half) +
    blend * boxedSincSquared(x, (whole + 1) * half)
  );
};

/** `sinc^2` stays under `1 / d^2`, `d` being the distance from the widest box to the axis. */
export const streakBound = (
  peak: number,
  x: number,
  widest: number,
  y: number,
): number => {
  const clear = Math.max(Math.abs(x) - widest, 1);
  return peak / (clear * clear * Math.max(y * y, 1));
};

/** The pattern value under which each scratch's term stays below its part of the display cutoff. */
export const negligibleStreak = (irradiance: number, share: number): number =>
  FLARE_CUTOFF / SCRATCHES.length / Math.max(irradiance * share, 1e-20);

export const streakPsf = (
  theta: Vec2,
  wavelength: number,
  pupil: number,
  pixelAngle: number,
  sourceRadius: number,
  scratches: readonly Scratch[] = SCRATCHES,
  negligible = 0,
): number => {
  const area = scratches.reduce(
    (sum, { length, width }) => sum + length * pupil * width,
    0,
  );
  let sum = 0;
  for (const scratch of scratches) {
    const angle = degToRad(scratch.angleDeg);
    const direction: Vec2 = [Math.cos(angle), Math.sin(angle)];
    const length = scratch.length * pupil;
    const along = theta[0] * direction[0] + theta[1] * direction[1];
    const across = theta[1] * direction[0] - theta[0] * direction[1];
    const scale = (Math.PI * length) / wavelength;
    const step =
      pixelAngle * Math.max(Math.abs(direction[0]), Math.abs(direction[1]));
    const y = (Math.PI * scratch.width * across) / wavelength;
    const peak =
      ((length * scratch.width) / area) *
      (length / wavelength) *
      (scratch.width / wavelength);
    const widest = 0.5 * scale * (2 * step + Math.sqrt(3) * sourceRadius);
    if (streakBound(peak, scale * along, widest, y) < negligible) continue;
    const fall = y === 0 ? 1 : Math.sin(y) / y;
    sum +=
      peak *
      acrossStreak(scale * along, scale, step, sourceRadius) *
      fall *
      fall;
  }
  return sum;
};

export const coreWeight = (delta: Vec2): number =>
  Math.max(1 - Math.abs(delta[0]) / CORE_HALF_WIDTH, 0) *
  Math.max(1 - Math.abs(delta[1]) / CORE_HALF_WIDTH, 0);

export const coreEnergy = (
  blades: LensFlareBlades,
  source: Vec2,
  wavelength: number,
  pupil: number,
  pixelAngle: number,
  sourceRadius: number,
): number => {
  const first = (position: number): number =>
    Math.floor(position - 0.5) - (CORE_HALF_WIDTH - 1) + 0.5;
  let energy = 0;
  for (let y = 0; y < 2 * CORE_HALF_WIDTH; y++) {
    for (let x = 0; x < 2 * CORE_HALF_WIDTH; x++) {
      const delta: Vec2 = [
        first(source[0]) + x - source[0],
        first(source[1]) + y - source[1],
      ];
      energy +=
        coreWeight(delta) *
        aperturePsf(
          blades,
          [delta[0] * pixelAngle, delta[1] * pixelAngle],
          wavelength,
          pupil,
          pixelAngle,
          sourceRadius,
        );
    }
  }
  return energy * pixelAngle * pixelAngle;
};

export const scratchedPsf = (
  blades: LensFlareBlades,
  delta: Vec2,
  wavelength: number,
  pupil: number,
  pixelAngle: number,
  sourceRadius: number,
  core: number,
): number => {
  const theta: Vec2 = [delta[0] * pixelAngle, delta[1] * pixelAngle];
  const share = scatteredShare(blades, wavelength, pupil);
  const clean = aperturePsf(
    blades,
    theta,
    wavelength,
    pupil,
    pixelAngle,
    sourceRadius,
  );
  return (
    clean * (1 - coreWeight(delta) * Math.min(share / core, 1)) +
    share * streakPsf(theta, wavelength, pupil, pixelAngle, sourceRadius)
  );
};
