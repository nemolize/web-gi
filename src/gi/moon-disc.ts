import {
  atmosphereModel,
  sunIrradianceAtGround,
  sunVisibleFraction,
} from "@/gi/atmosphere";
import { EARTH_RADIUS_KM, MOON_DISC, MOON_DISTANCE_KM } from "@/gi/celestial";
import type { Vec3 } from "@/gi/math";
import { scale, vec3 } from "@/gi/math";
import {
  FULL_MOON_TO_SUN_RATIO,
  lunarAngles,
  moonPhaseAngleDeg,
  moonPhaseFactor,
} from "@/gi/moon";
import { sunDirection } from "@/gi/scene";
import type { SkyLightSettings } from "@/gi/sky-light";
import { solarAngles } from "@/gi/sky-model";

/** Allen's law is fitted up to here; past it the reflectance is held, so the crescent's radiance stays finite. */
export const PHASE_LAW_MAX_DEG = 150;

/** Disc integral of the Lommel-Seeliger law at a phase angle, relative to full phase. */
export const lommelSeeligerPhase = (phaseAngleDeg: number): number => {
  if (phaseAngleDeg <= 0) return 1;
  if (phaseAngleDeg >= 180) return 0;
  const half = (phaseAngleDeg * Math.PI) / 360;
  return 1 - Math.sin(half) * Math.tan(half) * Math.log(1 / Math.tan(half / 2));
};

/** NASA Earth fact sheet: visual geometric albedo. */
const EARTH_GEOMETRIC_ALBEDO = 0.434;

/** Earthlight on the moon relative to sunlight: the Earth as a Lambert sphere, in the phase opposite to the moon's. */
export const earthshineRatio = (moonPhaseAngle: number): number => {
  const earthPhase = ((180 - moonPhaseAngle) * Math.PI) / 180;
  const lambert =
    (Math.sin(earthPhase) + (Math.PI - earthPhase) * Math.cos(earthPhase)) /
    Math.PI;
  return (
    EARTH_GEOMETRIC_ALBEDO * (EARTH_RADIUS_KM / MOON_DISTANCE_KM) ** 2 * lambert
  );
};

export type MoonDisc = {
  readonly direction: Vec3;
  /** Multiplies the shader's `mu0 / (mu0 + mu)` to give radiance. */
  readonly radianceScale: Vec3;
  /** Added to that law over the whole disc: the Earth lies towards the viewer, so its light reflects evenly. */
  readonly earthshine: number;
  readonly toSun: Vec3;
};

/** Not the settings' sun angles: clamped at -20 degrees, they would bend the phase at night. */
const unclampedSunDirection = ({
  sunDayOfYear,
  sunHour,
  latitudeDeg,
  longitudeDeg,
}: SkyLightSettings): Vec3 => {
  const { azimuthDeg, elevationDeg } = solarAngles(sunDayOfYear, sunHour, {
    latitudeDeg,
    longitudeDeg,
  });
  return sunDirection(azimuthDeg, elevationDeg);
};

export const moonDisc = (
  sunIrradiance: Vec3,
  settings: SkyLightSettings,
): MoonDisc => {
  const { sunDayOfYear, sunHour, moonAgeDays } = settings;
  const moon = lunarAngles(sunDayOfYear, sunHour, moonAgeDays, settings);
  const phaseAngle = moonPhaseAngleDeg(moonAgeDays);
  const fitted = Math.min(phaseAngle, PHASE_LAW_MAX_DEG);
  // At full phase the law is 1/2 everywhere, hence the 2.
  const reflectance =
    (2 * FULL_MOON_TO_SUN_RATIO * moonPhaseFactor(fitted)) /
    (lommelSeeligerPhase(fitted) * MOON_DISC.solidAngle);
  const visible = sunVisibleFraction(
    moon.elevationDeg,
    MOON_DISC.angularRadius,
  );
  const transmitted =
    visible > 0
      ? scale(
          sunIrradianceAtGround(
            atmosphereModel(),
            moon.elevationDeg,
            sunIrradiance,
            MOON_DISC.angularRadius,
          ),
          1 / visible,
        )
      : vec3(0, 0, 0);
  return {
    direction: sunDirection(moon.azimuthDeg, moon.elevationDeg),
    radianceScale: scale(transmitted, reflectance),
    // Full-phase radiance, ratio * E / solid angle, dimmed to earthlight.
    earthshine:
      (earthshineRatio(phaseAngle) * lommelSeeligerPhase(fitted)) /
      (2 * moonPhaseFactor(fitted)),
    toSun: unclampedSunDirection(settings),
  };
};
