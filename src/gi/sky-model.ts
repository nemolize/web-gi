export type Location = {
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
};

export const TOKYO: Location = { latitudeDeg: 35.6852, longitudeDeg: 139.7528 };

const RAD = Math.PI / 180;

export const solarHourAngle = (
  dayOfYear: number,
  clockHour: number,
  location: Location,
): number => {
  const standardMeridian = Math.round(location.longitudeDeg / 15) * 15;
  const yearAngle = ((2 * Math.PI) / 365) * (dayOfYear - 81);
  const equationOfTimeMinutes =
    9.87 * Math.sin(2 * yearAngle) -
    7.53 * Math.cos(yearAngle) -
    1.5 * Math.sin(yearAngle);
  const solarHour =
    clockHour +
    (location.longitudeDeg - standardMeridian) / 15 +
    equationOfTimeMinutes / 60;
  return 15 * (solarHour - 12) * RAD;
};

export const horizontalAngles = (
  latitudeDeg: number,
  declination: number,
  hourAngle: number,
): { readonly azimuthDeg: number; readonly elevationDeg: number } => {
  const latitude = latitudeDeg * RAD;
  const sinElevation =
    Math.sin(latitude) * Math.sin(declination) +
    Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const westOfSouth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitude) -
      Math.tan(declination) * Math.cos(latitude),
  );
  return {
    azimuthDeg: -westOfSouth / RAD,
    elevationDeg: Math.asin(Math.max(-1, Math.min(1, sinElevation))) / RAD,
  };
};

export const OBLIQUITY = 23.44 * RAD;

/** Sun's ecliptic longitude in radians: 0 at the equinox, day 81. */
export const solarEclipticLongitude = (dayOfYear: number): number =>
  ((360 * (dayOfYear - 81)) / 365) * RAD;

const solarDeclination = (dayOfYear: number): number =>
  OBLIQUITY * Math.sin(solarEclipticLongitude(dayOfYear));

/**
 * Sun azimuth (about +Y from +Z, west negative, the room's +Z side being south)
 * and elevation for a day of the year and a clock hour of the time zone whose
 * meridian (a multiple of 15 degrees) is nearest the longitude. The hour is
 * corrected for the longitude's offset from it and for the equation of time.
 */
export const solarAngles = (
  dayOfYear: number,
  clockHour: number,
  location: Location = TOKYO,
): { readonly azimuthDeg: number; readonly elevationDeg: number } =>
  horizontalAngles(
    location.latitudeDeg,
    solarDeclination(dayOfYear),
    solarHourAngle(dayOfYear, clockHour, location),
  );
