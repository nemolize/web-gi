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
calendars. This rules out following those conventions only. The meridian clock
and the date without a year are how the app works today, and changing either
for physical accuracy stays open.

These are political conventions, not physics: governments set them and change
them. Following them does not make the light of a given sun position any more
correct, and once the app takes them on, the same argument asks for every
calendar in use around the world.

## Consequences

- Where the civil offset in force, daylight saving included, differs from the
  meridian's, the sun and moon at a clock reading are not where a local clock
  would put them.
- At a fixed clock reading, the sun and moon jump by an hour's motion as the
  longitude crosses the border between two meridians' 15-degree bands.
- No time zone data is shipped or kept up to date.
