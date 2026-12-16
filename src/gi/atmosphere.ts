import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";
import type { Medium, PhaseFunction } from "@/gi/medium";
import { CLEAR_MEDIUM, phaseValue } from "@/gi/medium";
import { SUN_COS_RADIUS } from "@/gi/tone";

export const GROUND_RADIUS_M = 6_360_000;
export const TOP_RADIUS_M = 6_460_000;

/** Incident solar irradiance, equal in all channels; chosen empirically, no fixed source (`docs/atmosphere.md`). */
export const SOLAR_IRRADIANCE: Vec3 = vec3(7, 7, 7);

export const GROUND_ALBEDO = 0.3;

const SUN_ANGULAR_RADIUS = Math.acos(SUN_COS_RADIUS);

/** The sky table: rows by view elevation, columns by angle from the sun's azimuth. Mirrored by `scene.wgsl`. */
export const SKY_LUT_ELEVATION = 48;
export const SKY_LUT_AZIMUTH = 40;
export const SKY_LUT_TEXELS = SKY_LUT_ELEVATION * SKY_LUT_AZIMUTH;

const RAD = Math.PI / 180;
const HORIZON_DISTANCE = Math.sqrt(
  TOP_RADIUS_M * TOP_RADIUS_M - GROUND_RADIUS_M * GROUND_RADIUS_M,
);
const ATMOSPHERE_HEIGHT = TOP_RADIUS_M - GROUND_RADIUS_M;
const FOUR_PI = 4 * Math.PI;

const DEPTH_MU = 128;
const DEPTH_R = 32;
const DEPTH_STEPS = 48;
const SKY_STEPS = 48;
const SUN_DEPTH_STEPS = 128;
const MS_ALTITUDES = 16;
const MS_MU = 32;
const MS_DIRECTIONS = 64;
const MS_STEPS = 16;

type Packed = {
  readonly scattering: readonly [number, number, number];
  readonly extinction: readonly [number, number, number];
  readonly inverseScaleHeight: number;
  readonly phase: PhaseFunction;
};

export type AtmosphereModel = {
  readonly components: readonly Packed[];
  readonly depth: Float64Array;
  multiScatter: Float64Array | undefined;
};

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const distanceToTop = (r: number, mu: number): number =>
  -r * mu +
  Math.sqrt(Math.max(r * r * mu * mu - r * r + TOP_RADIUS_M * TOP_RADIUS_M, 0));

const radiusAlong = (r: number, mu: number, distance: number): number =>
  Math.sqrt(Math.max(r * r + 2 * r * mu * distance + distance * distance, 0));

const coefficientsAt = (
  model: AtmosphereModel,
  heightM: number,
  out: Float64Array,
): void => {
  out.fill(0);
  for (const component of model.components) {
    const density = Math.exp(-heightM * component.inverseScaleHeight);
    for (let channel = 0; channel < 3; channel++) {
      out[channel] =
        (out[channel] ?? 0) + (component.scattering[channel] ?? 0) * density;
      out[3 + channel] =
        (out[3 + channel] ?? 0) +
        (component.extinction[channel] ?? 0) * density;
    }
  }
};

const opticalDepth = (
  model: AtmosphereModel,
  r: number,
  mu: number,
  length: number,
  steps: number,
  out: Float64Array,
): void => {
  out.fill(0, 0, 3);
  const scratch = new Float64Array(6);
  for (let i = 0; i < steps; i++) {
    const near = length * (i / steps) ** 2;
    const far = length * ((i + 1) / steps) ** 2;
    const middle = (near + far) / 2;
    const height = Math.max(radiusAlong(r, mu, middle) - GROUND_RADIUS_M, 0);
    coefficientsAt(model, height, scratch);
    for (let channel = 0; channel < 3; channel++) {
      out[channel] =
        (out[channel] ?? 0) + (scratch[3 + channel] ?? 0) * (far - near);
    }
  }
};

const packMedium = (medium: Medium): readonly Packed[] =>
  medium.map((component) => ({
    scattering: [
      component.scattering.x,
      component.scattering.y,
      component.scattering.z,
    ],
    extinction: [
      component.scattering.x + component.absorption.x,
      component.scattering.y + component.absorption.y,
      component.scattering.z + component.absorption.z,
    ],
    inverseScaleHeight: 1 / component.scaleHeightMetres,
    phase: component.phase,
  }));

/** Table coordinates that resolve the horizon (Bruneton and Neyret 2008). */
const depthCoordinates = (
  r: number,
  mu: number,
): { readonly xMu: number; readonly xR: number } => {
  const rho = Math.sqrt(Math.max(r * r - GROUND_RADIUS_M * GROUND_RADIUS_M, 0));
  const minimum = TOP_RADIUS_M - r;
  const maximum = rho + HORIZON_DISTANCE;
  return {
    xMu: clamp((distanceToTop(r, mu) - minimum) / (maximum - minimum), 0, 1),
    xR: clamp(rho / HORIZON_DISTANCE, 0, 1),
  };
};

const buildDepthTable = (
  model: Omit<AtmosphereModel, "depth">,
): Float64Array => {
  const table = new Float64Array(DEPTH_MU * DEPTH_R * 3);
  const holder = { ...model, depth: new Float64Array(0) };
  const out = new Float64Array(3);
  for (let row = 0; row < DEPTH_R; row++) {
    const rho = (row / (DEPTH_R - 1)) * HORIZON_DISTANCE;
    const r = Math.sqrt(rho * rho + GROUND_RADIUS_M * GROUND_RADIUS_M);
    const minimum = TOP_RADIUS_M - r;
    const maximum = rho + HORIZON_DISTANCE;
    for (let column = 0; column < DEPTH_MU; column++) {
      const d = minimum + (column / (DEPTH_MU - 1)) * (maximum - minimum);
      const mu =
        d <= 0
          ? 1
          : clamp(
              (TOP_RADIUS_M * TOP_RADIUS_M - r * r - d * d) / (2 * r * d),
              -1,
              1,
            );
      opticalDepth(holder, r, mu, d, DEPTH_STEPS, out);
      const at = (row * DEPTH_MU + column) * 3;
      table[at] = out[0] ?? 0;
      table[at + 1] = out[1] ?? 0;
      table[at + 2] = out[2] ?? 0;
    }
  }
  return table;
};

const models = new WeakMap<Medium, AtmosphereModel>();

export const atmosphereModel = (
  medium: Medium = CLEAR_MEDIUM,
): AtmosphereModel => {
  const known = models.get(medium);
  if (known !== undefined) return known;
  const partial = { components: packMedium(medium), multiScatter: undefined };
  const model: AtmosphereModel = {
    ...partial,
    depth: buildDepthTable(partial),
  };
  models.set(medium, model);
  return model;
};

const depthToTop = (
  model: AtmosphereModel,
  r: number,
  mu: number,
  out: Float64Array,
): void => {
  const { xMu, xR } = depthCoordinates(r, mu);
  const column = xMu * (DEPTH_MU - 1);
  const row = xR * (DEPTH_R - 1);
  const c0 = Math.min(Math.floor(column), DEPTH_MU - 2);
  const r0 = Math.min(Math.floor(row), DEPTH_R - 2);
  const fc = column - c0;
  const fr = row - r0;
  for (let channel = 0; channel < 3; channel++) {
    const at = (rr: number, cc: number): number =>
      model.depth[(rr * DEPTH_MU + cc) * 3 + channel] ?? 0;
    out[channel] =
      at(r0, c0) * (1 - fc) * (1 - fr) +
      at(r0, c0 + 1) * fc * (1 - fr) +
      at(r0 + 1, c0) * (1 - fc) * fr +
      at(r0 + 1, c0 + 1) * fc * fr;
  }
};

const sunBlocked = (r: number, mu: number): boolean =>
  mu < -Math.sqrt(Math.max(1 - (GROUND_RADIUS_M / r) ** 2, 0));

const phaseOf = (phase: PhaseFunction, cosine: number): number =>
  phaseValue(phase, cosine);

const fibonacciSphere = (count: number): readonly Vec3[] =>
  Array.from({ length: count }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / count;
    const radius = Math.sqrt(1 - y * y);
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    return vec3(radius * Math.cos(angle), y, radius * Math.sin(angle));
  });

const SPHERE = fibonacciSphere(MS_DIRECTIONS);

/** Light scattered more than once, as an isotropic source for a unit sun: Hillaire (2020) section 5.5. */
const multiScatterCell = (
  model: AtmosphereModel,
  heightM: number,
  mu: number,
): readonly [number, number, number] => {
  const r = GROUND_RADIUS_M + heightM;
  const sun = vec3(Math.sqrt(Math.max(1 - mu * mu, 0)), mu, 0);
  const sunDepth = new Float64Array(3);
  const scratch = new Float64Array(6);
  const radiance = [0, 0, 0];
  const transfer = [0, 0, 0];
  for (const direction of SPHERE) {
    const top = distanceToTop(r, direction.y);
    const discriminant =
      r * r * direction.y * direction.y - r * r + GROUND_RADIUS_M ** 2;
    const toGround =
      direction.y < 0 && discriminant >= 0
        ? -r * direction.y - Math.sqrt(discriminant)
        : Infinity;
    const length = Math.min(top, toGround);
    const throughput = [1, 1, 1];
    for (let step = 0; step < MS_STEPS; step++) {
      const near = length * (step / MS_STEPS) ** 2;
      const far = length * ((step + 1) / MS_STEPS) ** 2;
      const width = far - near;
      const middle = (near + far) / 2;
      const q = vec3(
        direction.x * middle,
        r + direction.y * middle,
        direction.z * middle,
      );
      const rq = Math.hypot(q.x, q.y, q.z);
      const muSun = (q.x * sun.x + q.y * sun.y) / rq;
      coefficientsAt(model, Math.max(rq - GROUND_RADIUS_M, 0), scratch);
      const lit = !sunBlocked(rq, muSun);
      if (lit) depthToTop(model, rq, muSun, sunDepth);
      for (let channel = 0; channel < 3; channel++) {
        const scattering = scratch[channel] ?? 0;
        const extinction = scratch[3 + channel] ?? 0;
        const through = Math.exp(-extinction * width);
        const sunlight = lit ? Math.exp(-(sunDepth[channel] ?? 0)) : 0;
        const source = (scattering * sunlight) / FOUR_PI;
        const gain = (1 - through) / extinction;
        radiance[channel] =
          (radiance[channel] ?? 0) + (throughput[channel] ?? 0) * source * gain;
        transfer[channel] =
          (transfer[channel] ?? 0) +
          (throughput[channel] ?? 0) * scattering * gain;
        throughput[channel] = (throughput[channel] ?? 0) * through;
      }
    }
    if (toGround <= top) {
      const hit = vec3(
        direction.x * toGround,
        r + direction.y * toGround,
        direction.z * toGround,
      );
      const rg = Math.hypot(hit.x, hit.y, hit.z);
      const cosine = (hit.x * sun.x + hit.y * sun.y) / rg;
      if (cosine > 0) {
        depthToTop(model, rg, cosine, sunDepth);
        for (let channel = 0; channel < 3; channel++) {
          radiance[channel] =
            (radiance[channel] ?? 0) +
            ((throughput[channel] ?? 0) *
              GROUND_ALBEDO *
              cosine *
              Math.exp(-(sunDepth[channel] ?? 0))) /
              Math.PI;
        }
      }
    }
  }
  const resolve = (channel: number): number => {
    const mean = (radiance[channel] ?? 0) / MS_DIRECTIONS;
    const again = (transfer[channel] ?? 0) / MS_DIRECTIONS;
    return mean / (1 - again);
  };
  return [resolve(0), resolve(1), resolve(2)];
};

const buildMultiScatter = (model: AtmosphereModel): Float64Array => {
  const table = new Float64Array(MS_ALTITUDES * MS_MU * 3);
  for (let row = 0; row < MS_ALTITUDES; row++) {
    const height = ATMOSPHERE_HEIGHT * (row / (MS_ALTITUDES - 1)) ** 2;
    for (let column = 0; column < MS_MU; column++) {
      const mu = -1 + (2 * column) / (MS_MU - 1);
      const cell = multiScatterCell(model, height, mu);
      table.set(cell, (row * MS_MU + column) * 3);
    }
  }
  return table;
};

const multiScatterAt = (
  model: AtmosphereModel,
  heightM: number,
  mu: number,
  out: Float64Array,
): void => {
  model.multiScatter ??= buildMultiScatter(model);
  const row =
    Math.sqrt(clamp(heightM / ATMOSPHERE_HEIGHT, 0, 1)) * (MS_ALTITUDES - 1);
  const column = ((clamp(mu, -1, 1) + 1) / 2) * (MS_MU - 1);
  const r0 = Math.min(Math.floor(row), MS_ALTITUDES - 2);
  const c0 = Math.min(Math.floor(column), MS_MU - 2);
  const fr = row - r0;
  const fc = column - c0;
  const table = model.multiScatter;
  for (let channel = 0; channel < 3; channel++) {
    const at = (rr: number, cc: number): number =>
      table[(rr * MS_MU + cc) * 3 + channel] ?? 0;
    out[channel] =
      at(r0, c0) * (1 - fc) * (1 - fr) +
      at(r0, c0 + 1) * fc * (1 - fr) +
      at(r0 + 1, c0) * (1 - fc) * fr +
      at(r0 + 1, c0 + 1) * fc * fr;
  }
};

const OBSERVER_RADIUS = GROUND_RADIUS_M;

export type SkyOptions = {
  /** Irradiance outside the atmosphere; `SOLAR_IRRADIANCE` when omitted. */
  readonly incident?: Vec3;
  readonly multipleScattering?: boolean;
  readonly exactSunDepth?: boolean;
  readonly steps?: number;
};

export const skyRadianceAt = (
  model: AtmosphereModel,
  sunElevationDeg: number,
  elevationRad: number,
  azimuthRad: number,
  options: SkyOptions = {},
): Vec3 => {
  const steps = options.steps ?? SKY_STEPS;
  const multiple = options.multipleScattering ?? true;
  const incident = options.incident ?? SOLAR_IRRADIANCE;
  const sunElevation = sunElevationDeg * RAD;
  const sun = vec3(Math.cos(sunElevation), Math.sin(sunElevation), 0);
  const view = vec3(
    Math.cos(elevationRad) * Math.cos(azimuthRad),
    Math.sin(elevationRad),
    Math.cos(elevationRad) * Math.sin(azimuthRad),
  );
  const cosine = view.x * sun.x + view.y * sun.y + view.z * sun.z;
  const length = distanceToTop(OBSERVER_RADIUS, view.y);
  const sunDepth = new Float64Array(3);
  const scratch = new Float64Array(6);
  const ms = new Float64Array(3);
  const radiance = [0, 0, 0];
  const throughput = [1, 1, 1];
  for (let step = 0; step < steps; step++) {
    const near = length * (step / steps) ** 2;
    const far = length * ((step + 1) / steps) ** 2;
    const width = far - near;
    const middle = (near + far) / 2;
    const qx = view.x * middle;
    const qy = OBSERVER_RADIUS + view.y * middle;
    const qz = view.z * middle;
    const rq = Math.hypot(qx, qy, qz);
    const muSun = (qx * sun.x + qy * sun.y) / rq;
    const height = Math.max(rq - GROUND_RADIUS_M, 0);
    const lit = !sunBlocked(rq, muSun);
    if (lit) {
      if (options.exactSunDepth === true) {
        opticalDepth(
          model,
          rq,
          muSun,
          distanceToTop(rq, muSun),
          SUN_DEPTH_STEPS,
          sunDepth,
        );
      } else depthToTop(model, rq, muSun, sunDepth);
    }
    if (multiple) multiScatterAt(model, height, muSun, ms);
    coefficientsAt(model, height, scratch);
    const single = [0, 0, 0];
    if (lit) {
      for (const component of model.components) {
        const density = Math.exp(-height * component.inverseScaleHeight);
        const phase = phaseOf(component.phase, cosine);
        for (let channel = 0; channel < 3; channel++) {
          single[channel] =
            (single[channel] ?? 0) +
            (component.scattering[channel] ?? 0) * density * phase;
        }
      }
    }
    for (let channel = 0; channel < 3; channel++) {
      const extinction = scratch[3 + channel] ?? 0;
      const sunlight = lit ? Math.exp(-(sunDepth[channel] ?? 0)) : 0;
      const source =
        channelOf(incident, channel) *
        ((single[channel] ?? 0) * sunlight +
          (multiple ? (scratch[channel] ?? 0) * (ms[channel] ?? 0) : 0));
      const through = Math.exp(-extinction * width);
      radiance[channel] =
        (radiance[channel] ?? 0) +
        (throughput[channel] ?? 0) * source * ((1 - through) / extinction);
      throughput[channel] = (throughput[channel] ?? 0) * through;
    }
  }
  return vec3(radiance[0] ?? 0, radiance[1] ?? 0, radiance[2] ?? 0);
};

const channelOf = (value: Vec3, channel: number): number =>
  channel === 0 ? value.x : channel === 1 ? value.y : value.z;

const elevationOfRow = (row: number): number =>
  (Math.PI / 2) * (row / (SKY_LUT_ELEVATION - 1)) ** 2;
const azimuthOfColumn = (column: number): number =>
  Math.PI * (column / (SKY_LUT_AZIMUTH - 1)) ** 2;

export const skyTable = (
  model: AtmosphereModel,
  sunElevationDeg: number,
  incident: Vec3 = SOLAR_IRRADIANCE,
): Float32Array => {
  const table = new Float32Array(SKY_LUT_TEXELS * 4);
  for (let row = 0; row < SKY_LUT_ELEVATION; row++) {
    for (let column = 0; column < SKY_LUT_AZIMUTH; column++) {
      const radiance = skyRadianceAt(
        model,
        sunElevationDeg,
        elevationOfRow(row),
        azimuthOfColumn(column),
        { incident },
      );
      const at = (row * SKY_LUT_AZIMUTH + column) * 4;
      table[at] = radiance.x;
      table[at + 1] = radiance.y;
      table[at + 2] = radiance.z;
    }
  }
  return table;
};

/** Mirrors `atmosphereRadiance` in `scene.wgsl`: radiance of an escaped ray, read from a `skyTable`. */
export const skyRadianceFromTable = (
  table: Float32Array,
  dir: Vec3,
  toSun: Vec3,
): Vec3 => {
  const elevation = Math.asin(clamp(dir.y, 0, 1));
  const rowCoordinate =
    Math.sqrt(elevation / (Math.PI / 2)) * (SKY_LUT_ELEVATION - 1);
  const horizontal = Math.hypot(dir.x, dir.z);
  const sunHorizontal = Math.hypot(toSun.x, toSun.z);
  const cosine =
    horizontal > 1e-6 && sunHorizontal > 1e-6
      ? clamp(
          (dir.x * toSun.x + dir.z * toSun.z) / (horizontal * sunHorizontal),
          -1,
          1,
        )
      : 1;
  const columnCoordinate =
    Math.sqrt(Math.acos(cosine) / Math.PI) * (SKY_LUT_AZIMUTH - 1);
  const row = Math.min(Math.floor(rowCoordinate), SKY_LUT_ELEVATION - 2);
  const column = Math.min(Math.floor(columnCoordinate), SKY_LUT_AZIMUTH - 2);
  const fr = rowCoordinate - row;
  const fc = columnCoordinate - column;
  const fetch = (r: number, c: number, channel: number): number =>
    table[(r * SKY_LUT_AZIMUTH + c) * 4 + channel] ?? 0;
  const blend = (channel: number): number =>
    fetch(row, column, channel) * (1 - fc) * (1 - fr) +
    fetch(row, column + 1, channel) * fc * (1 - fr) +
    fetch(row + 1, column, channel) * (1 - fc) * fr +
    fetch(row + 1, column + 1, channel) * fc * fr;
  return vec3(blend(0), blend(1), blend(2));
};

export const sunVisibleFraction = (elevationDeg: number): number => {
  const ratio = clamp((elevationDeg * RAD) / SUN_ANGULAR_RADIUS, -1, 1);
  const angle = Math.acos(ratio);
  const segment = angle - ratio * Math.sqrt(1 - ratio * ratio);
  return 1 - segment / Math.PI;
};

/** The one place direct sunlight is attenuated: the incident irradiance through the atmosphere, once. */
export const sunIrradianceAtGround = (
  model: AtmosphereModel,
  elevationDeg: number,
  incident: Vec3 = SOLAR_IRRADIANCE,
): Vec3 => {
  const visible = sunVisibleFraction(elevationDeg);
  if (visible <= 0) return vec3(0, 0, 0);
  const mu = Math.sin(Math.max(elevationDeg, 0) * RAD);
  const depth = new Float64Array(3);
  opticalDepth(
    model,
    OBSERVER_RADIUS,
    mu,
    distanceToTop(OBSERVER_RADIUS, mu),
    SUN_DEPTH_STEPS,
    depth,
  );
  return vec3(
    incident.x * Math.exp(-(depth[0] ?? 0)) * visible,
    incident.y * Math.exp(-(depth[1] ?? 0)) * visible,
    incident.z * Math.exp(-(depth[2] ?? 0)) * visible,
  );
};

export const depthToTopFromTable = (
  model: AtmosphereModel,
  r: number,
  mu: number,
): Vec3 => {
  const out = new Float64Array(3);
  depthToTop(model, r, mu, out);
  return vec3(out[0] ?? 0, out[1] ?? 0, out[2] ?? 0);
};

export const depthToTopExact = (
  model: AtmosphereModel,
  r: number,
  mu: number,
): Vec3 => {
  const out = new Float64Array(3);
  opticalDepth(model, r, mu, distanceToTop(r, mu), 512, out);
  return vec3(out[0] ?? 0, out[1] ?? 0, out[2] ?? 0);
};
