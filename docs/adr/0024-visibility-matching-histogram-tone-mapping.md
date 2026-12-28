# ADR 0024 - Tone mapping matches contrast visibility from a luminance histogram

- Status: accepted

## Context

Facing the low sun in the Outdoor scene washed the whole frame out: auto
exposure metered mostly the ground and the sky landed on the shoulder of an
empirical ACES-like curve.

## Decision

The display curve is the histogram adjustment of Larson, Rushmeier and Piatko
(1997), rebuilt each metered frame.

- Units: `SOLAR_IRRADIANCE` (ADR 0015) stands for 133,334 lx (Darula, Kittler
  and Gueymard 2005), so radiance reads in cd/m2.
- Histogram: 100 bins of ln luminance over the frame's range, each of the
  meter's samples weighted by the solid angle it covers. A sample is the mean
  radiance of its whole cell in the 64x64 grid, as the paper averages about one
  degree per sample.
  - Deviation: a sample's weight is split between the two nearest bin centres,
    not put in one bin.
- Ceiling (eq. 7c, thresholds of table 1): a bin gets no more display range
  than keeps scene contrast from looking stronger than it would in the scene.
- A scene that fits the display's range is scaled linearly, centred in it.
  - Deviation: a wider scene does not jump to the histogram. Its curve may differ
    from the whole range squeezed evenly into the display (in shares of the
    display's log range) by no more than the scene's log range exceeds the
    display's, counted in display ranges. So it meets the linear scale where the
    scene just fits, and is the histogram's own from two display ranges. The
    bound is this renderer's design, not the paper's.
- Stopping the trim (section 4.4): the paper stops at one tolerance, 2.5% of the
  samples.
  - Deviation: the curve is the mean over tolerances spread evenly from half of
    that value up to it. With one tolerance, a sample moving a little could
    change the number of passes, or collapse the trim, and repaint the frame.
    The half is a numerical choice.
  - Deviation: a pass collapses on the samples it leaves, not, as in the paper,
    on those it starts with. With the paper's order the continuity sweep and
    the window test failed, so some frames collapse here that did not before.
- Dimming: no world luminance shows brighter than `m * L`, with
  `m = t(Lda) / t(Lwa)` (Ward 1994, as used by Ferwerda et al. 1996) and `t` the
  thresholds of table 1. `Lda` is half the display's peak. Without it the
  histogram stretched a moonlit scene over the whole display, brighter than noon.
  - Deviation: `Lwa` is the log-average of the meter's samples, not the paper's
    half of the highest luminance, which the sun's disc would set and black out
    the frame around it.
- Night: the scale `m` is also held to `a(Lwa) * (Ldmax - Ldmin) / Lwa`, with
  `a(Y) = 1.03 - 2 / (2 + log10(Y + 1))` (Krawczyk, Myszkowski and Seidel 2005,
  eq. 11, a key their authors chose empirically). Threshold matching alone keeps
  detail visible, so a full-moon night read as an overcast evening.
  - On top of it, `NIGHT_STOPS = 3` stops are taken off, ramped in log
    luminance across the paper's mesopic range (5.6 to 0.0056 cd/m2). This is a
    perceptual choice made by eye among 0 to 3 stops, not physics.
  - Combining the key with the histogram curve is this renderer's own design.
- Where the trim of eq. 7c collapses although the range is wider than the
  display's (a peaked histogram, such as a night scene with the moon in view),
  the scale above applies. A tolerance that collapses enters the mean as display
  white at every luminance, and the scale then caps the result.
  Centring the range instead showed the whole scene black.
- A shoulder rolls light brighter than the adaptation level off, up to the
  brightest pixel of the frame (ADR 0025).
- Automatic exposure spans the key over the meter's luminance limits (1.8e-4 to
  1.8e7); the slider covers the same range on a log track.
- Display: the curve is built for 4 to 125 cd/m2 (Pattanaik et al. 2000,
  section 4.3).
- Output encoding starts at the sRGB reference black, 0.2 cd/m2
  (IEC 61966-2-1), and the dimming cap rests on it too, so a night keeps its
  level. Subtracting 4 cd/m2 (Larson et al., section 6) crushed shadows on a
  screen darker than that: at noon a box's front over its top read 0.27 of the
  lit luminance against 0.36 in the scene.
  - Deviation: the curve's contrast ceiling still assumes a 4 cd/m2 black.
    Moving every use to the sRGB levels (0.2 and 80) darkened the shadows facing
    the sun further.

The curve is built on the CPU from samples read back from the meter, so it
follows the picture a few frames behind, and is eased over time with the
brightening time constant of the exposure. The highlight shoulder's white does
not wait for it (ADR 0025). Building it in one GPU invocation
took about 2.5 ms of a 10 ms frame and was rejected. Manual exposure, which San Francisco and Berlin use, keeps the previous ACES-like
curve and shoulder: it fixes a camera rather than adapting a viewer. Exposure is
still metered for glare and the lens flare.

## Precision of the stored radiance

Twilight and moonlit radiance is about 1e-6 render units, where a half float
has only a few steps (about 6e-8 apart) and the night gain showed each one as
several display codes. Every target that holds unexposed radiance is therefore
`rgba32float`. `reference[1]`, idle outside Reference PT, also serves as the raw
illumination, the middle a-trous step and the lighting upsample, and TAA
presents its history directly, so a 720x540 frame grows by at most 3 MiB.
`e2e-tests/sky-precision.spec.js` compares the stored sky with its tables.

Rejected: a fixed pre-scale of the stored radiance (the sun's disc, capped at
30000 units, leaves room for about 2x), and a square-root encoding in half float
(no extra memory or bandwidth, but every reader and writer has to apply it).

## Measured effect

The figures below, up to the sun's disc section, were taken before the output
black moved from 4 to 0.2 cd/m2.

Outdoor facing the sun at 18:00 keeps a coloured sky and visible shadowed
faces. A moonlit night at 22:00 is far darker than noon (median display code of
about 16 of 255, against about 120) and keeps the colours of its surfaces. In
`e2e-tests/auto-exposure.spec.js` the ground at dusk
is about half as bright as at noon, and the Cornell box wall chroma is about 59
(the previous look was asserted above 65).

## The sun's disc on an unjittered pixel

A pixel centre that is not jittered (the G-buffer, and TAA while the camera
moves) averages the sun's disc over its area.

Area of the white region around the sun on a 390x292 view while panning, in
pixels, over 10 frames (at rest: 627 to 705):

| Meter sample | Disc in the pixel | Panning    |
| ------------ | ----------------- | ---------- |
| one pixel    | centre only       | 592 to 799 |
| one pixel    | area average      | 23 to 170  |
| cell mean    | centre only       | 520 to 718 |
| cell mean    | area average      | 640 to 690 |

On a 960x720 view the range did not change. The meter pass went from under 0.01
to 0.07 ms (median GPU time, `e2e-tests/bdpt-timing.spec.js`).

## Continuity in the metered samples

The three cases (fits, trimmed, collapsed) did not meet, so one bright cell
could repaint the frame, and easing over time only turned the jump into a pulse.
`tone-map-continuity.test.ts` sweeps one bright sample over five decades and
bounds the step of a fixed luminance's display code.

Rejected, each failing that sweep: no bound against the squeezed range (steps of
50 to 105 codes), one bin per sample (1.2 codes), and a single tolerance (1.8
codes).

Rejected, passing the sweep but not the look: a weighted mix of the histogram
with a linear scale. Held at the darkest sample, the scale blew out the Cornell
box's back wall; squeezed over the whole range, it left a room's window short of
white.

Known limits:

- The averaged and bounded curve does not solve eq. 7c exactly.
- A scene somewhat wider than the display's range can look very different from
  before. With 4095 meter cells of 280 to 320 cd/m2 and one 50 times brighter
  than the darkest, a 300 cd/m2 surface shows at display code 65, against 192.
- The sweep's bounds hold on its four frames, not on every frame: over a 10 to
  60 cd/m2 base, a 25 cd/m2 surface steps by up to 3.9 codes at 4000 steps and
  2.0 at 8000, and a 10 cd/m2 surface by 5.3 and 2.8.
- Some narrow indoor-level frames show brighter than before. With 4095 meter
  cells of 10 to 60 cd/m2, a 30 cd/m2 surface shows at display code 129. One
  more cell of 0.5 cd/m2 takes it to 183, against 153 before; one of 6000 cd/m2
  takes it to 182, against 148.
- A collapse is spread over only half the tolerance, and the sweep does not vary
  how many cells a bright source covers. With cells of 600000 cd/m2 in that
  base, a 30 cd/m2 surface moves by up to 10.7 codes as one more cell turns
  bright, against 1.6 before.
- The threshold fit of table 1, as rounded, steps by 2.7% at an adaptation of
  0.036 cd/m2 and by 0.7% at 79 cd/m2. It is not corrected.

## Not modelled

- Rod vision. Below about 5.6 cd/m2 the eye loses colour, and the paper models
  it (eq. 13); a moonlit scene then comes out grey. It was built and removed
  because a lit scene should keep its colour: the picture shows the radiance's
  own colour, as a long camera exposure would.
- The paper's veiling glare (the renderer's own glare stands in) and loss of
  acuity.
- The display's luminances are assumed, not measured.
- Emitters of scenes without a sun were authored without units, so their
  absolute levels are not realistic.
- The paper measures on 1 degree foveal samples; a cell of the meter's grid is
  only about that size, and varies with the field of view.

## Rejected

- Naka-Rushton response written straight to the display: compressed twice, so
  the picture was hazy.
- Pattanaik et al. (2000) with a global adaptation: keeps only about 0.16 to 5
  times the adaptation luminance, which blew out the horizon and crushed
  shadows.
- Local adaptation (Pattanaik and Yee 2002): spatial scale and weights to
  choose, and more work per frame.
