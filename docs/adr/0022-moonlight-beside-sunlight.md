# ADR 0022 - The moon is a second directional light beside the sun

- Status: accepted

## Context

After sunset the only light left was the twilight sky, so a night frame was
black. The moon is sunlight reflected, so the atmosphere model already scatters
it correctly if given a smaller incident irradiance ([atmosphere](../atmosphere.md)).
Through twilight the sun's sky and the moon's light on the ground are both
significant, and both bodies can be up at once.

## Decision

The sun keeps its lanes of `Uniforms`, and the moon has its own beside them
(direction, irradiance, visible share of the disc) with its own sky table. Both
are summed: one shadow ray each for direct light, both glints on water, and two
sky tables, each read about its own body's azimuth, since scattering is linear
in the incident light. The moon's position is the ecliptic point at its
elongation from the sun; its brightness is `10^-5.6` of the sun's times Allen's
phase law.

The moon's light and sky are left out while the sun's centre is above the
horizon, so a day frame costs no second shadow ray or table read. Even a full
moon at the zenith then adds under 2^-11, the step of the half-float frame
buffers, to diffuse light and sky beside a sun on the horizon
(`sky-light.test.ts`). Its glint on water is as unseen: measured on the
generated terrain's river in Reference PT, adding it brightened the water by
0.01% at 16:00 and 0.02% at 18:30. Summing at every hour was tried and cost 2
to 7% of frame time in the realtime methods and 19 to 28% in Reference PT (one
Apple GPU, `outdoor`, 720x540, by day and at dusk). The disc itself is drawn at
any hour.

The lens flare is still drawn for one source, whichever of the two gives the
stronger one in the current view. A lens flares on every bright source, so this
is a gap ([#705](https://github.com/nemolize/web-gi/issues/705)).

The moon's disc is drawn on its own, at any time of day, as a sphere lit by the
sun with the Lommel-Seeliger law and scaled to Allen's irradiance.

Automatic exposure is widened to reach it: the metering floor goes from 1e-4 to
1e-8 and the gain ceiling from 1000 to 1e4. A moonlit ground is about 3e-6
radiance, so a gain of 1e4 shows it at about 0.03: dim but visible. The ceiling
is deliberately below the 6e4 that would key it to mid grey, which made a moonlit
night read as bright as day. Both are chosen empirically, with no fixed source.
(The ceiling and what keeps a night dark are superseded by ADR 0024.)

A gain ceiling of 1e4 (1e3 before) also keys frames that need a gain between
1e3 and 1e4 to mid grey, where the old ceiling left them darker: civil twilight
at sun elevation about -2.5 to -5 degrees, and dim scenes without an atmosphere.

The lens flare once saturated at `FLARE_FULL_LUMINANCE` (6000, chosen empirically); [ADR 0023](0023-lens-flare-aperture-diffraction.md) removed that cap, so the flare now scales with the disc's exposed irradiance.

## Rejected

- One body at a time, the moon written into the sun's lanes when its sky was the
  brighter: it dropped the moon's direct light, shadows and water reflection
  through twilight, and the ground brightened in one step at the hand-over.
- Picking one of the two at random for each shadow ray, weighted by irradiance:
  unbiased for one ray, but in the sun's shadow the moon's rare sample returns a
  sun-sized value, a bright speck.
- Scaling the moon up to fit the old exposure range: a non-physical knob that
  would also brighten the sky and disc.

## Known limits

These approximate a real moon and are deliberate:

- The moon moves uniformly along the ecliptic: no orbital eccentricity or
  inclination, and no parallax (about 1 degree). Against PyEphem 2026, sampled
  every 2 hours while the moon is up at Tokyo, Sydney, Berlin and San Francisco,
  with its true age given, the direction is off by about 6 degrees at the median
  and up to 13. The date slider has no year, so it cannot fix the orbit's phase
  that eccentricity and inclination depend on.
- Earthshine takes the Earth as a Lambert sphere of one geometric albedo (NASA
  Earth fact sheet), with the sunlight's colour, and lights the disc only, not
  the ground. No surface markings or stars, and the disc does not hide the sun
  (no eclipses).
- Allen's law is fitted up to about 150 degrees; past it the disc keeps the
  reflectance it has there, so the thinning crescent's radiance stays finite.
  The disc then carries less than the irradiance the moon gives as the light.
- One lens flare, not one per body (#705). The moon's takes the disc as
  uniform, not as its lit part.
- The frame buffers that hold unexposed radiance (`rgba16float`: TAA history,
  illumination, a-trous) quantise moonlight to f16 subnormal steps (about 6e-8),
  which can band at the highest gains; pre-exposing them is not done here.
- As the light, near new moon, Allen's law gives about 3e-4 of full, which is
  still dark.

## Measured effect

The position error is in Known limits; the unit tests (`moon.test.ts`,
`moon-disc.test.ts`, `sky-light.test.ts`) and the two browser frames in the
atmosphere doc cover the rest. The second light's frame cost is in
[atmosphere](../atmosphere.md). The wider metering floor lets
very dark pixels (1e-8 to 1e-4) into the mean of every scene; a scene with a
large region that dark can be metered brighter than before.
