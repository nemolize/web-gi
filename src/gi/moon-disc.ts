import {
  atmosphereModel,
  sunIrradianceAtGround,
  sunVisibleFraction,
} from "@/gi/atmosphere";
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
import { SUN_SOLID_ANGLE } from "@/gi/tone";

/** Allen's law is fitted up to here; past it the reflectance is held, so the crescent's radiance stays finite. */
export const PHASE_LAW_MAX_DEG = 150;

/** Disc integral of the Lommel-Seeliger law at a phase angle, relative to full phase. */
export const lommelSeeligerPhase = (phaseAngleDeg: number): number => {
  if (phaseAngleDeg <= 0) return 1;
  if (phaseAngleDeg >= 180) return 0;
  const half = (phaseAngleDeg * Math.PI) / 360;
  return 1 - Math.sin(half) * Math.tan(half) * Math.log(1 / Math.tan(half / 2));
};

export type MoonDisc = {
  readonly direction: Vec3;
  /** Multiplies the shader's `mu0 / (mu0 + mu)` to give radiance. */
  readonly radianceScale: Vec3;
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
  const fitted = Math.min(moonPhaseAngleDeg(moonAgeDays), PHASE_LAW_MAX_DEG);
  // At full phase the law is 1/2 everywhere, hence the 2.
  const reflectance =
    (2 * FULL_MOON_TO_SUN_RATIO * moonPhaseFactor(fitted)) /
    (lommelSeeligerPhase(fitted) * SUN_SOLID_ANGLE);
  const visible = sunVisibleFraction(moon.elevationDeg);
  const transmitted =
    visible > 0
      ? scale(
          sunIrradianceAtGround(
            atmosphereModel(),
            moon.elevationDeg,
            sunIrradiance,
          ),
          1 / visible,
        )
      : vec3(0, 0, 0);
  return {
    direction: sunDirection(moon.azimuthDeg, moon.elevationDeg),
    radianceScale: scale(transmitted, reflectance),
    toSun: unclampedSunDirection(settings),
  };
};
