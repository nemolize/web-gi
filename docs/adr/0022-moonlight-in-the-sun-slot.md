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

Automatic exposure is widened to reach it: the metering floor goes from 1e-4 to
1e-8 and the gain ceiling from 1000 to 1e6 (a moonlit ground is about 3e-6
radiance and needs a gain near 6e4). Both are chosen empirically, with no
fixed source, to cover moonlight with a margin.

Known cost: automatic exposure brings any dark frame to the same key, so a
moonlit night reads about as bright as day, and so does a moonless deep
twilight (sun near -10 to -18 degrees). A night-adaptation key that falls with
the metered luminance would read darker; it is not done here.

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

- No orbital inclination (about 5 degrees) or parallax (about 1 degree), so the
  position is good to a few degrees.
- The disc is full whatever the phase: no crescent shape, no earthshine, no stars.
- The frame buffers that hold unexposed radiance (`rgba16float`: TAA history,
  illumination, a-trous) quantise moonlight to f16 subnormal steps (about 6e-8),
  which can band at the highest gains; pre-exposing them is not done here.
- Allen's law is fitted to phase angles up to about 150 degrees; near new moon
  it gives about 3e-4 of full, which is still dark.
- Where the sun and moon skies are nearly equal the choice can step the sky by
  a small amount as the time slider crosses the crossover; the brightness is
  continuous there by construction, the hue and direction are not.

## Measured effect

Not measured beyond the unit tests (`moon.test.ts`, `sky-light.test.ts`) and
the two browser frames in the atmosphere doc. The wider metering floor lets
very dark pixels (1e-8 to 1e-4) into the mean of every scene; a scene with a
large region that dark can be metered brighter than before.
