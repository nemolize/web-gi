import type { Vec3 } from "@/gi/math";
import { add, scale as scaleVec, vec3 } from "@/gi/math";

export type SceneScale = {
  readonly metresPerUnit: number;
  readonly referenceHeight: number;
};

export type PhaseFunction =
  | { readonly kind: "rayleigh" }
  | { readonly kind: "henyeyGreenstein"; readonly g: number };

export type MediumComponent = {
  readonly name: "air" | "aerosol" | "fog";
  readonly scattering: Vec3;
  readonly absorption: Vec3;
  readonly scaleHeightMetres: number;
  readonly phase: PhaseFunction;
};

export type Medium = readonly MediumComponent[];

/** Rayleigh air, after Hillaire (2020). */
export const AIR: MediumComponent = {
  name: "air",
  scattering: vec3(5.802e-6, 13.558e-6, 33.1e-6),
  absorption: vec3(0, 0, 0),
  scaleHeightMetres: 8000,
  phase: { kind: "rayleigh" },
};

/** Mie aerosol, after Hillaire (2020). */
export const AEROSOL: MediumComponent = {
  name: "aerosol",
  scattering: vec3(3.996e-6, 3.996e-6, 3.996e-6),
  absorption: vec3(4.44e-7, 4.44e-7, 4.44e-7),
  scaleHeightMetres: 1200,
  phase: { kind: "henyeyGreenstein", g: 0.8 },
};

/** Fog a scene declares: extinction per metre at the reference height, falling off as `exp(-h / scaleHeightMetres)`. */
export type Fog = {
  readonly extinctionPerMetre: number;
  readonly scaleHeightMetres: number;
};

/** g = 0.85 for droplets. */
export const FOG_PHASE_G = 0.85;

export const assertFog = ({
  extinctionPerMetre,
  scaleHeightMetres,
}: Fog): void => {
  if (
    !(extinctionPerMetre > 0) ||
    !Number.isFinite(extinctionPerMetre) ||
    !(scaleHeightMetres > 0) ||
    !Number.isFinite(scaleHeightMetres)
  ) {
    throw new RangeError(
      "A fog layer needs a positive, finite extinction and scale height",
    );
  }
};

export const fogComponent = (fog: Fog): MediumComponent => {
  assertFog(fog);
  const { extinctionPerMetre, scaleHeightMetres } = fog;
  return {
    name: "fog",
    scattering: vec3(
      extinctionPerMetre,
      extinctionPerMetre,
      extinctionPerMetre,
    ),
    absorption: vec3(0, 0, 0),
    scaleHeightMetres,
    phase: { kind: "henyeyGreenstein", g: FOG_PHASE_G },
  };
};

/** Extinction times visibility: the contrast of a distant target falls to 2 % (Koschmieder). */
const KOSCHMIEDER = 3.912;

export const fogFromVisibility = (
  visibilityMetres: number,
  scaleHeightMetres: number,
): Fog => {
  if (!(visibilityMetres > 0)) {
    throw new RangeError("A fog layer needs a positive visibility");
  }
  return {
    extinctionPerMetre: KOSCHMIEDER / visibilityMetres,
    scaleHeightMetres,
  };
};

export const fogLayer = (
  visibilityMetres: number,
  scaleHeightMetres: number,
): MediumComponent =>
  fogComponent(fogFromVisibility(visibilityMetres, scaleHeightMetres));

export const CLEAR_MEDIUM: Medium = [AIR, AEROSOL];

export const extinction = (component: MediumComponent): Vec3 =>
  add(component.scattering, component.absorption);

export const densityAt = (
  component: MediumComponent,
  heightMetres: number,
): number => Math.exp(-Math.max(heightMetres, 0) / component.scaleHeightMetres);

export const densityIntegral = (
  component: MediumComponent,
  startHeightMetres: number,
  riseMetres: number,
  lengthMetres: number,
): number => {
  if (riseMetres === 0) {
    return lengthMetres * densityAt(component, startHeightMetres);
  }
  const H = component.scaleHeightMetres;
  const climb = Math.abs(riseMetres);
  const endHeightMetres = startHeightMetres + riseMetres;
  const lowest = Math.min(startHeightMetres, endHeightMetres);
  const highest = Math.max(startHeightMetres, endHeightMetres);
  const belowSpan = highest <= 0 ? climb : lowest < 0 ? -lowest : 0;
  const aboveFrom = Math.max(lowest, 0);
  const aboveSpan = highest <= 0 ? 0 : lowest >= 0 ? climb : highest;
  // expm1 keeps the span-over-scale-height ratio exact for a near-horizontal ray.
  const above = H * Math.exp(-aboveFrom / H) * -Math.expm1(-aboveSpan / H);
  return ((belowSpan + above) * lengthMetres) / climb;
};

/** `direction` need not be unit length; `length` is in scene units and must be finite and not negative. */
export const transmittance = (
  medium: Medium,
  scale: SceneScale,
  from: Vec3,
  direction: Vec3,
  length: number,
): Vec3 => {
  const norm = Math.hypot(direction.x, direction.y, direction.z);
  if (!Number.isFinite(length) || length < 0 || !(norm > 0)) {
    throw new RangeError(
      "A ray needs a finite, non-negative length and a direction",
    );
  }
  const startHeightMetres =
    (from.y - scale.referenceHeight) * scale.metresPerUnit;
  const lengthMetres = length * scale.metresPerUnit;
  const riseMetres = (direction.y / norm) * lengthMetres;
  let depth = vec3(0, 0, 0);
  for (const component of medium) {
    const integral = densityIntegral(
      component,
      startHeightMetres,
      riseMetres,
      lengthMetres,
    );
    depth = add(depth, scaleVec(extinction(component), integral));
  }
  return vec3(Math.exp(-depth.x), Math.exp(-depth.y), Math.exp(-depth.z));
};

export const phaseValue = (phase: PhaseFunction, cosTheta: number): number => {
  if (phase.kind === "rayleigh") {
    return (3 / (16 * Math.PI)) * (1 + cosTheta * cosTheta);
  }
  const { g } = phase;
  const denominator = 1 + g * g - 2 * g * cosTheta;
  return (1 - g * g) / (4 * Math.PI * denominator * Math.sqrt(denominator));
};
