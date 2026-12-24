import {
  atmosphereModel,
  irradianceAtGround,
  visibleDiscFraction,
} from "@/gi/atmosphere";
import { MOON_DISC, SUN_DISC } from "@/gi/celestial";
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
  /** Absent while the sun is up, when moonlight is far too faint to see (ADR 0022). */
  readonly moon: BodyLight | undefined;
};

const lightOf = (
  azimuthDeg: number,
  elevationDeg: number,
  incident: Vec3,
  { angularRadius }: { readonly angularRadius: number },
): BodyLight => {
  const model = atmosphereModel();
  return {
    azimuthDeg,
    elevationDeg,
    irradiance: irradianceAtGround(
      model,
      elevationDeg,
      angularRadius,
      incident,
    ),
    visible: visibleDiscFraction(elevationDeg, angularRadius),
    table: skyTable(model, elevationDeg, incident),
  };
};

export const moonAnglesOf = (settings: SkyLightSettings) =>
  lunarAngles(
    settings.sunDayOfYear,
    settings.sunHour,
    settings.moonAgeDays,
    settings,
  );

export const skyLight = (
  sunIrradiance: Vec3,
  settings: SkyLightSettings,
): SkyLight => {
  const sun = lightOf(
    clampSunAzimuth(settings.sunAzimuthDeg),
    clampSunElevation(settings.sunElevationDeg),
    sunIrradiance,
    SUN_DISC,
  );
  if (sun.elevationDeg >= 0) return { sun, moon: undefined };
  const moonAngles = moonAnglesOf(settings);
  const moon = lightOf(
    clampSunAzimuth(moonAngles.azimuthDeg),
    clampSunElevation(moonAngles.elevationDeg),
    scale(sunIrradiance, moonIrradianceScale(settings.moonAgeDays)),
    MOON_DISC,
  );
  return { sun, moon };
};
