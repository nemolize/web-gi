# ADR 0026 - No civil time zones, daylight saving or local calendars

- Status: accepted

## Context

The clock of the Time of day slider is that of the meridian, a multiple of 15
degrees, nearest the longitude (`solarHourAngle` in `src/gi/sky-model.ts`). The
time people actually keep at a place differs from it: zone borders are not
meridians, and some places move their clocks for part of the year.
[#710](https://github.com/nemolize/web-gi/issues/710) asked the app to follow
those civil zones and daylight saving time.

## Decision

The app does not implement civil time zones, daylight saving time or local
calendars. The clock stays on the nearest meridian, and the date stays a month
and day of a 365-day year.

These are political conventions, not physics: governments set them and change
them. Following them does not make the light of a given sun position any more
correct, and once the app takes them on, the same argument asks for every
calendar in use around the world.

## Consequences

- Where the civil offset differs from the meridian's, or in daylight saving
  time, the sun and moon at a clock reading are not where a local clock would
  put them.
- Moving the longitude from one meridian's 15-degree band to the next moves
  them by an hour.
- No time zone data is shipped or kept up to date.
