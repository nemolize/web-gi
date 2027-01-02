// CPU mirror of `shaders/lens-flare.wgsl`; `lens-flare.test.ts` pins its constants. Model: ADR 0023.

import type { LensFlareBlades } from "@/gi/settings";

/** The camera is a pinhole, so the lens is assumed; see ADR 0023. */
export const SENSOR_HEIGHT = 0.024;
export const APERTURE_F_NUMBER = 8;
/** Dominant wavelengths of the sRGB red, green and blue primaries, in metres. */
export const WAVELENGTH_RED = 611e-9;
export const WAVELENGTH_GREEN = 549e-9;
export const WAVELENGTH_BLUE = 464e-9;
/** Past this the series is accurate to about 1e-5, and the rational form's `z^8` nears the f32 range. */
export const SINE_INTEGRAL_SERIES_FROM = 20;
/** Half an 8-bit step of sRGB's linear toe: a flare below it changes no displayed value. */
export const FLARE_CUTOFF = 0.5 / (255 * 12.92);

export type Vec2 = readonly [x: number, y: number];

export const apertureArea = (blades: number, pupil: number): number =>
  blades === 0
    ? Math.PI * pupil * pupil
    : (blades / 2) * pupil * pupil * Math.sin((2 * Math.PI) / blades);

export const pupilRadius = (tanHalfFov: number): number =>
  SENSOR_HEIGHT / (4 * APERTURE_F_NUMBER * tanHalfFov);

/** Auxiliary functions of the sine integral (Abramowitz and Stegun 5.2.38-39), for `z` of at least 1. */
const sineIntegralF = (z: number): number => {
  if (z > SINE_INTEGRAL_SERIES_FROM) {
    const w = 1 / (z * z);
    return (1 - 2 * w + 24 * w * w) / z;
  }
  const z2 = z * z;
  const z4 = z2 * z2;
  const z6 = z4 * z2;
  const z8 = z4 * z4;
  return (
    (z8 + 38.027264 * z6 + 265.187033 * z4 + 335.67732 * z2 + 38.102495) /
    (z8 + 40.021433 * z6 + 322.624911 * z4 + 570.23628 * z2 + 157.105423) /
    z
  );
};

const sineIntegralG = (z: number): number => {
  if (z > SINE_INTEGRAL_SERIES_FROM) {
    const w = 1 / (z * z);
    return (1 - 6 * w + 120 * w * w) * w;
  }
  const z2 = z * z;
  const z4 = z2 * z2;
  const z6 = z4 * z2;
  const z8 = z4 * z4;
  return (
    (z8 + 42.242855 * z6 + 302.757865 * z4 + 352.018498 * z2 + 21.821899) /
    (z8 + 48.196927 * z6 + 482.485984 * z4 + 1114.978885 * z2 + 449.690326) /
    (z * z)
  );
};

export const sineIntegral = (z: number): number => {
  if (z < 1) {
    const z2 = z * z;
    return z * (1 - z2 / 18 + (z2 * z2) / 600 - (z2 * z2 * z2) / 35280);
  }
  return (
    Math.PI / 2 -
    sineIntegralF(z) * Math.cos(z) -
    sineIntegralG(z) * Math.sin(z)
  );
};

/** The integral of `sinc(t)^2` from `x` to infinity, for `x > 0`; a tail keeps differences exact. */
const sincSquaredTail = (x: number): number => {
  const z = 2 * x;
  const s = Math.sin(x);
  if (z < 1) return Math.PI / 2 - sineIntegral(z) + (x === 0 ? 0 : (s * s) / x);
  return (
    sineIntegralF(z) * Math.cos(z) +
    sineIntegralG(z) * Math.sin(z) +
    (s * s) / x
  );
};

/** Mean of `sinc(t)^2` over `[x - h, x + h]`: the PSF's transverse profile seen through a pixel `2h` wide. */
export const boxedSincSquared = (x: number, h: number): number => {
  if (h < 0.1) {
    const s = x === 0 ? 1 : Math.sin(x) / x;
    return s * s;
  }
  const a = x - h;
  const b = x + h;
  const area =
    a >= 0
      ? sincSquaredTail(a) - sincSquaredTail(b)
      : b <= 0
        ? sincSquaredTail(-b) - sincSquaredTail(-a)
        : Math.PI - sincSquaredTail(-a) - sincSquaredTail(b);
  return area / (2 * h);
};

export const edgeAngle = (blades: number, edge: number): number =>
  (2 * Math.PI * edge) / blades;

/** Half-width of the box that blurs an edge as much as a pixel and a uniform source disc together. */
export const edgeSoftness = (pixelHalf: number, sourceRadius: number): number =>
  Math.sqrt(pixelHalf * pixelHalf + 0.75 * sourceRadius * sourceRadius);

/** Pixel-averaged PSF per steradian of a source disc of `sourceRadius`; see ADR 0023. */
export const aperturePsf = (
  blades: LensFlareBlades,
  theta: Vec2,
  wavelength: number,
  pupil: number,
  pixelAngle: number,
  sourceRadius: number,
): number => {
  const rho2 = theta[0] * theta[0] + theta[1] * theta[1];
  const rho = Math.sqrt(rho2);
  if (blades === 0) {
    const peak = apertureArea(blades, pupil) / (wavelength * wavelength);
    if (rho === 0) return peak;
    const x = (2 * Math.PI * pupil * rho) / wavelength;
    return peak * Math.min(1, 4 / (Math.PI * x * x * x));
  }
  const half = Math.PI / blades;
  const area = apertureArea(blades, pupil);
  if (rho2 === 0) return area / (wavelength * wavelength);
  const length = 2 * pupil * Math.sin(half);
  const crossTermSoftening = wavelength / (Math.PI * length);
  const amplitude = (n: Vec2, t: Vec2): number => {
    const along = theta[0] * n[0] + theta[1] * n[1];
    const across = theta[0] * t[0] + theta[1] * t[1];
    return (
      (along * across) /
      (rho2 * (across * across + crossTermSoftening * crossTermSoftening))
    );
  };
  let sum = 0;
  let cross = 0;
  let previous = 0;
  for (let edge = 0; edge < blades; edge++) {
    const angle = edgeAngle(blades, edge);
    const n: Vec2 = [Math.cos(angle), Math.sin(angle)];
    const t: Vec2 = [-n[1], n[0]];
    const along = theta[0] * n[0] + theta[1] * n[1];
    const across = theta[0] * t[0] + theta[1] * t[1];
    const x = (Math.PI * length * across) / wavelength;
    const pixelHalf =
      0.5 * pixelAngle * Math.max(Math.abs(t[0]), Math.abs(t[1]));
    const h =
      (Math.PI * length * edgeSoftness(pixelHalf, sourceRadius)) / wavelength;
    sum += (along * along * boxedSincSquared(x, h)) / (rho2 * rho2);
    const own = amplitude(n, t);
    cross += edge === 0 ? 0 : own * previous;
    previous = own;
    if (edge === blades - 1) {
      const first = edgeAngle(blades, 0);
      cross +=
        own *
        amplitude(
          [Math.cos(first), Math.sin(first)],
          [-Math.sin(first), Math.cos(first)],
        );
    }
  }
  const psf =
    (length * length * sum) / (4 * Math.PI * Math.PI * area) -
    (2 * cross * wavelength * wavelength) / ((2 * Math.PI) ** 4 * area);
  return Math.min(Math.max(psf, 0), area / (wavelength * wavelength));
};

export const ghostDistance = (
  blades: LensFlareBlades,
  point: Vec2,
  size: number,
): number => {
  if (blades === 0) return Math.hypot(point[0], point[1]) - size;
  const half = Math.PI / blades;
  const circumradius =
    size * Math.sqrt((2 * Math.PI) / (blades * Math.sin(2 * half)));
  let farthest = Number.NEGATIVE_INFINITY;
  for (let edge = 0; edge < blades; edge++) {
    const angle = edgeAngle(blades, edge);
    farthest = Math.max(
      farthest,
      point[0] * Math.cos(angle) + point[1] * Math.sin(angle),
    );
  }
  return farthest - circumradius * Math.cos(half);
};

export const ghostCoverage = (distance: number, edge: number): number =>
  Math.min(Math.max(0.5 - distance / (2 * edge), 0), 1);
