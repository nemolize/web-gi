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

export type BodyLight = {
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly irradiance: Vec3;
  readonly visible: number;
  readonly table: Float32Array;
};

export type SkyLight = {
  readonly sun: BodyLight;
  readonly moon: BodyLight;
};

const lightOf = (
  azimuthDeg: number,
  elevationDeg: number,
  incident: Vec3,
): BodyLight => {
  const model = atmosphereModel();
  return {
    azimuthDeg,
    elevationDeg,
    irradiance: sunIrradianceAtGround(model, elevationDeg, incident),
    visible: sunVisibleFraction(elevationDeg),
    table: skyTable(model, elevationDeg, incident),
  };
};

export const skyLight = (
  sunIrradiance: Vec3,
  settings: SkyLightSettings,
): SkyLight => {
  const sun = lightOf(
    clampSunAzimuth(settings.sunAzimuthDeg),
    clampSunElevation(settings.sunElevationDeg),
    sunIrradiance,
  );
  const moonAngles = lunarAngles(
    settings.sunDayOfYear,
    settings.sunHour,
    settings.moonAgeDays,
    settings,
  );
  const moon = lightOf(
    clampSunAzimuth(moonAngles.azimuthDeg),
    clampSunElevation(moonAngles.elevationDeg),
    scale(sunIrradiance, moonIrradianceScale(settings.moonAgeDays)),
  );
  return { sun, moon };
};
