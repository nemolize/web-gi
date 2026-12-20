import {
  atmosphereModel,
  sunIrradianceAtGround,
  sunVisibleFraction,
} from "@/gi/atmosphere";
import type { Vec3 } from "@/gi/math";
import { scale } from "@/gi/math";
import { lunarAngles, moonIrradianceScale } from "@/gi/moon";
import type { RenderSettings } from "@/gi/settings";
import { clampSunAzimuth, clampSunElevation } from "@/gi/settings";
import { skyTable } from "@/gi/sky-table";

export type SkyLightSettings = Pick<
  RenderSettings,
  | "sunAzimuthDeg"
  | "sunElevationDeg"
  | "sunDayOfYear"
  | "sunHour"
  | "latitudeDeg"
  | "longitudeDeg"
  | "moonAgeDays"
>;

export type SkyLight = {
  readonly body: "sun" | "moon";
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly irradiance: Vec3;
  readonly visible: number;
  readonly table: Float32Array;
};

const meanLuminanceCache = new WeakMap<Float32Array, number>();

const meanLuminance = (table: Float32Array): number => {
  const known = meanLuminanceCache.get(table);
  if (known !== undefined) return known;
  let sum = 0;
  const texels = table.length / 4;
  for (let texel = 0; texel < texels; texel++) {
    sum +=
      0.2126 * (table[texel * 4] ?? 0) +
      0.7152 * (table[texel * 4 + 1] ?? 0) +
      0.0722 * (table[texel * 4 + 2] ?? 0);
  }
  const mean = sum / texels;
  meanLuminanceCache.set(table, mean);
  return mean;
};

const lightOf = (
  body: SkyLight["body"],
  azimuthDeg: number,
  elevationDeg: number,
  incident: Vec3,
): SkyLight => {
  const model = atmosphereModel();
  return {
    body,
    azimuthDeg,
    elevationDeg,
    irradiance: sunIrradianceAtGround(model, elevationDeg, incident),
    visible: sunVisibleFraction(elevationDeg),
    table: skyTable(model, elevationDeg, incident),
  };
};

/** The body with the brighter sky table holds the slot (sun on a tie); the moon is compared only below a sunset sun. */
export const skyLight = (
  sunIrradiance: Vec3,
  settings: SkyLightSettings,
): SkyLight => {
  const sun = lightOf(
    "sun",
    clampSunAzimuth(settings.sunAzimuthDeg),
    clampSunElevation(settings.sunElevationDeg),
    sunIrradiance,
  );
  if (sun.elevationDeg >= 0) return sun;
  const moonAngles = lunarAngles(
    settings.sunDayOfYear,
    settings.sunHour,
    settings.moonAgeDays,
    settings,
  );
  const moon = lightOf(
    "moon",
    clampSunAzimuth(moonAngles.azimuthDeg),
    clampSunElevation(moonAngles.elevationDeg),
    scale(sunIrradiance, moonIrradianceScale(settings.moonAgeDays)),
  );
  return meanLuminance(moon.table) > meanLuminance(sun.table) ? moon : sun;
};
