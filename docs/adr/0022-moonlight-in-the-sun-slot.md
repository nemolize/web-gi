# ADR 0022 - Moonlight takes the sun's directional-light slot

- Status: accepted

## Context

After sunset the only light left was the twilight sky, so a night frame was
black. The moon is sunlight reflected, so the atmosphere model already scatters
it correctly if given a smaller incident irradiance ([atmosphere](../atmosphere.md)).

## Decision

One directional body at a time: the moon is written into the sun's lanes of
`Uniforms` (direction, irradiance, visible share of the disc) and the sky table
is built for it, so no shader changes. The holder is whichever body's sky table
has the larger mean luminance (a plain mean over the table's texels, not
weighted by solid angle), the sun on a tie, compared only while the sun is below
the horizon. The moon's position is the ecliptic point at its elongation from
the sun; its brightness is `10^-5.6` of the sun's times Allen's phase law.

The one-body choice covers lighting and scattering only. The moon's disc is
drawn on its own, at any time of day, as a sphere lit by the sun with the
Lommel-Seeliger law and scaled to Allen's irradiance.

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

- A second directional light in every pass: it touches the shadow, water, fog
  and glare code for a source about 10^5 times dimmer than the sun, and the two
  never matter at once (twilight sky outshines the moon until about -15 degrees).
- Switching at a fixed sun elevation: the sky would jump by a different amount
  for every moon age.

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
- While the sun holds the slot, a mirror shows the moon's disc to the camera but
  not to light that has already bounced off a diffuse surface; water does not
  reflect the moon, and the moon has no lens flare (#708).
- The frame buffers that hold unexposed radiance (`rgba16float`: TAA history,
  illumination, a-trous) quantise moonlight to f16 subnormal steps (about 6e-8),
  which can band at the highest gains; pre-exposing them is not done here.
- As the light, near new moon, Allen's law gives about 3e-4 of full, which is
  still dark.
- Where the sun and moon skies are nearly equal the choice can step the sky by
  a small amount as the time slider crosses the crossover; the brightness is
  continuous there by construction, the hue and direction are not. The choice
  does not weigh direct moonlight, so light on the ground steps up in one go
  when the moon takes over, until both bodies light the scene (#708).

## Measured effect

The position error is in Known limits; the unit tests (`moon.test.ts`,
`moon-disc.test.ts`, `sky-light.test.ts`) and the two browser frames in the
atmosphere doc cover the rest. The wider metering floor lets
very dark pixels (1e-8 to 1e-4) into the mean of every scene; a scene with a
large region that dark can be metered brighter than before.
