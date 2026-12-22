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
- Ceiling (eq. 7c, thresholds of table 1): a bin gets no more display range
  than keeps scene contrast from looking stronger than it would in the scene.
- A scene that fits the display's range is scaled linearly.
- Dimming: no world luminance shows brighter than `m * L`, with
  `m = t(Lda) / t(Lwa)` (Ward 1994, as used by Ferwerda et al. 1996) and `t` the
  thresholds of table 1. `Lda` is half the display's peak. Without it the
  histogram stretched a moonlit scene over the whole display, brighter than noon.
  - Deviation: `Lwa` is the log-average of the meter's samples, not the paper's
    half of the highest luminance, which the sun's disc would set and black out
    the frame around it.
- Display: 4 to 125 cd/m2 (Pattanaik et al. 2000, section 4.3).

The curve is built on the CPU from samples read back from the meter, so it
follows the picture a few frames behind, and is eased over time with the
brightening time constant of the exposure. Building it in one GPU invocation
took about 2.5 ms of a 10 ms frame and was rejected. Manual exposure, which San Francisco and Berlin use, keeps the previous ACES-like
curve and shoulder: it fixes a camera rather than adapting a viewer. Exposure is
still metered for glare and the lens flare.

## Measured effect

Outdoor facing the sun at 18:00 keeps a coloured sky and visible shadowed
faces. A moonlit night at 22:00 is clearly darker than noon and keeps the colours
of its surfaces; 18:00, 19:00 and noon did not visibly change with the dimming.
Of the scenes in the menu at their default settings, only Sponza changed (mean
grey 114 to 78 of 255). In `e2e-tests/auto-exposure.spec.js` the ground at dusk
is about half as bright as at noon, and the Cornell box wall chroma is about 59
(the previous look was asserted above 65).

## The sun's disc on an unjittered pixel

A pixel centre that is not jittered (the G-buffer, and TAA while the camera
moves) averages the sun's disc over its area, and the lens flare's visibility
test compares against the same average.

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
