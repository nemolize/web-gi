import type { AtmosphereModel } from "@/gi/atmosphere";
import { skyRadianceAt, SOLAR_IRRADIANCE } from "@/gi/atmosphere";
import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";

/** The sky table: rows by view elevation, columns by angle from the sun's azimuth. Mirrored by `scene-sky.wgsl`. */
export const SKY_LUT_ELEVATION = 48;
export const SKY_LUT_AZIMUTH = 40;
export const SKY_LUT_TEXELS = SKY_LUT_ELEVATION * SKY_LUT_AZIMUTH;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const elevationOfRow = (row: number): number =>
  (Math.PI / 2) * (row / (SKY_LUT_ELEVATION - 1)) ** 2;
const azimuthOfColumn = (column: number): number =>
  Math.PI * (column / (SKY_LUT_AZIMUTH - 1)) ** 2;

const buildSkyTable = (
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

/** Mirrors `skyTableRadiance` in `scene-sky.wgsl`: radiance of an escaped ray, read from a `skyTable`. */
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

/** The sun's table and the moon's table are both live, so one entry would rebuild every frame. */
const CACHED_TABLES = 2;
const cached: {
  readonly model: AtmosphereModel;
  readonly key: string;
  readonly table: Float32Array;
}[] = [];

export const skyTable = (
  model: AtmosphereModel,
  sunElevationDeg: number,
  incident: Vec3 = SOLAR_IRRADIANCE,
): Float32Array => {
  const key = `${String(sunElevationDeg)} ${String(incident.x)} ${String(incident.y)} ${String(incident.z)}`;
  const at = cached.findIndex(
    (entry) => entry.key === key && entry.model === model,
  );
  const [hit] = at < 0 ? [] : cached.splice(at, 1);
  const entry = hit ?? {
    model,
    key,
    table: buildSkyTable(model, sunElevationDeg, incident),
  };
  cached.unshift(entry);
  cached.length = Math.min(cached.length, CACHED_TABLES);
  return entry.table;
};
