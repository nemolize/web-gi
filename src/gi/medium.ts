import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";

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

/** Extinction `3.912 / visibility` (Koschmieder, 2 % contrast), all scattering; g = 0.85 for droplets. */
export const fogLayer = (
  visibilityMetres: number,
  scaleHeightMetres: number,
): MediumComponent => {
  if (!(visibilityMetres > 0) || !(scaleHeightMetres > 0)) {
    throw new Error("A fog layer needs a positive visibility and height");
  }
  const extinction = 3.912 / visibilityMetres;
  return {
    name: "fog",
    scattering: vec3(extinction, extinction, extinction),
    absorption: vec3(0, 0, 0),
    scaleHeightMetres,
    phase: { kind: "henyeyGreenstein", g: 0.85 },
  };
};

export const CLEAR_MEDIUM: Medium = [AIR, AEROSOL];

export const extinction = (component: MediumComponent): Vec3 =>
  vec3(
    component.scattering.x + component.absorption.x,
    component.scattering.y + component.absorption.y,
    component.scattering.z + component.absorption.z,
  );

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
  const H = component.scaleHeightMetres;
  const endHeightMetres = startHeightMetres + riseMetres;
  if (riseMetres === 0) {
    return lengthMetres * densityAt(component, startHeightMetres);
  }
  const lowest = Math.min(startHeightMetres, endHeightMetres);
  const highest = Math.max(startHeightMetres, endHeightMetres);
  const pathPerMetreOfHeight = lengthMetres / Math.abs(riseMetres);
  const below =
    lowest < 0 ? (Math.min(highest, 0) - lowest) * pathPerMetreOfHeight : 0;
  const aboveFrom = Math.max(lowest, 0);
  const above =
    highest > 0
      ? H *
        (Math.exp(-aboveFrom / H) - Math.exp(-highest / H)) *
        pathPerMetreOfHeight
      : 0;
  return below + above;
};

export const transmittance = (
  medium: Medium,
  scale: SceneScale,
  from: Vec3,
  direction: Vec3,
  length: number,
): Vec3 => {
  const startHeightMetres =
    (from.y - scale.referenceHeight) * scale.metresPerUnit;
  const lengthMetres = length * scale.metresPerUnit;
  const riseMetres = direction.y * lengthMetres;
  let depthX = 0;
  let depthY = 0;
  let depthZ = 0;
  for (const component of medium) {
    const integral = densityIntegral(
      component,
      startHeightMetres,
      riseMetres,
      lengthMetres,
    );
    const sigma = extinction(component);
    depthX += sigma.x * integral;
    depthY += sigma.y * integral;
    depthZ += sigma.z * integral;
  }
  return vec3(Math.exp(-depthX), Math.exp(-depthY), Math.exp(-depthZ));
};

export const phaseValue = (phase: PhaseFunction, cosTheta: number): number => {
  if (phase.kind === "rayleigh") {
    return (3 / (16 * Math.PI)) * (1 + cosTheta * cosTheta);
  }
  const { g } = phase;
  const denominator = 1 + g * g - 2 * g * cosTheta;
  return (1 - g * g) / (4 * Math.PI * denominator * Math.sqrt(denominator));
};
