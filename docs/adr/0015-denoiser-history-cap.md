# ADR 0015 — Denoiser history is resampled bilinearly and capped by tap sharpness

- Status: accepted
- Date: 2026-12-17

## Context

With a coarse lighting grid (25% render scale, lighting 1/4), the temporal
denoiser fetched history from the one nearest lighting pixel. Shading stayed
glued to the screen for several frames of camera rotation, then jumped.

## Decision

1. **History is resampled bilinearly** over the four surrounding lighting pixels
   that lie on the same surface, at the same size as after a resize.
2. **Interpolated history keeps at most 16 frames.** Resampling every frame
   blurs the history, and a cap lets new samples win back detail. The 16 is
   chosen empirically, no fixed source, and is shared with the resize path.
3. **At the same size the cap relaxes with the sum of squared raw tap weights**,
   from 16 at four even taps to no cap at one exact tap. A still camera
   reprojects onto whole texels, so it keeps converging to `maxHistory`.
   Weights are not renormalised: a lone surviving off-centre tap is not exact.

The cap is a deliberate bias-for-noise trade-off: it approximates the
correlation of resampled history, and costs some noise during camera motion.

## Measured

Relative error against a converged image after a 16-frame rotation, 25% / 1/4:
4.9% before, 2.4% after (0.25 deg/frame). Not measured: no cap at all, or other
cap values.

## Known limits

ReSTIR DI/GI reservoir reuse still picks the nearest lighting pixel.
