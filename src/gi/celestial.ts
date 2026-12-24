/** Sizes and mean distances of the bodies (NASA fact sheets); angles derive from these. */
export const SUN_RADIUS_KM = 695_700;
export const SUN_DISTANCE_KM = 149_597_871;
export const MOON_RADIUS_KM = 1737.4;
export const MOON_DISTANCE_KM = 384_400;
/** Mean radius; the atmosphere's `GROUND_RADIUS_M` is that model's own sphere. */
export const EARTH_MEAN_RADIUS_KM = 6371;

const disc = (radiusKm: number, distanceKm: number) => {
  const angularRadius = Math.asin(radiusKm / distanceKm);
  return {
    angularRadius,
    cosRadius: Math.cos(angularRadius),
    solidAngle: 4 * Math.PI * Math.sin(angularRadius / 2) ** 2,
  };
};

export const SUN_DISC = disc(SUN_RADIUS_KM, SUN_DISTANCE_KM);
export const MOON_DISC = disc(MOON_RADIUS_KM, MOON_DISTANCE_KM);
