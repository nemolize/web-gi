# ADR 0029 - The lens flare's imperfections are a few phase scratches on the stop

- Status: accepted

## Context

The flare of [ADR 0023](0023-lens-flare-aperture-diffraction.md) comes from an
ideal stop and flawless glass, so its spikes are regular. A real lens has fine
scratches, which add streaks at directions and strengths unrelated to the
blades.

## Decision

The `lensFlareImperfections` setting (off by default, display-only) adds three
straight scratches to the stop. Each is a groove that shifts the phase of the
light crossing it and absorbs none, so it only moves energy.

- A scratch of length `L` and width `w` diffracts as its rectangle:
  `(L w / lambda^2) sinc^2(pi L theta.t / lambda) sinc^2(pi w theta.n / lambda)`,
  `t` along the scratch. It integrates to one, and its streak runs perpendicular
  to the scratch.
- The scratches cover a share `a` of the stop and scatter
  `q = 4 a (1 - a) sin^2(pi d / lambda)` of the light, `d` being the optical path
  the groove adds. The scratches add incoherently, so their positions do not
  enter; only their directions, lengths and widths do.
- `q` is taken from the clean pattern's central 8x8 pixels, in proportion to
  what each holds (weighted down towards the edge), and added to the streaks.
  The flare pass measures that central energy once a frame, one pixel per
  invocation.
- Across a streak the profile is averaged over whole multiples of the pixel row
  spacing, mixed to keep the source disc's variance, so the energy does not
  depend on where the streak falls between pixels.

On the CPU mirror (`lens-flare-scratches.test.ts`) the imperfect pattern's
energy over an 800-pixel half-width differs from the clean one's by 3.4 percent
of `q` at 29 degrees and 1.4 percent at 62 degrees, mostly the streaks' tails
outside that frame.

## Deliberate biases

None of these is measured from a lens, and none varies with the scene.

| Value                                                 | Choice                  |
| ----------------------------------------------------- | ----------------------- |
| Scratches                                             | three                   |
| Directions (from screen right towards screen down)    | 107, 118 and 13 degrees |
| Lengths (share of the pupil radius)                   | 0.34, 0.2 and 0.14      |
| Widths                                                | 4, 3 and 6 micrometres  |
| Added optical path (the groove's depth times `n - 1`) | 100 nm                  |

- Lengths scale with the pupil so a scratch stays inside the stop at every field
  of view; widths do not, so a streak keeps its angular extent.
- The interference between the scratches and the clean stop is dropped, and the
  scattered energy is taken from the centre, which the source's disc covers,
  rather than spread as that interference would spread it.
- The source disc widens a streak across its axis only; along it the profile
  changes too slowly to matter.
- A scratch is not evaluated in a pixel where its bound stays under a third of
  the flare's display cutoff. Against the unskipped image the screenshots at 29
  and 62 degrees differ by at most 1 in 255, except 4 pixels by up to 5.
- The ghosts are unchanged.

## Cost

Measured on an Apple GPU through Metal at a 1333x750 render size (a 1920x1080
canvas at the render pixel cap), sun in view, median GPU frame time off, on, off:
circular stop 5.45, 5.67, 5.45 ms; 12 blades 7.98, 8.26, 7.98 ms. Without the
skip above the on values were 6.48 and 9.22 ms.

## Rejected

- An FFT of a mask texture: a 4 micrometre scratch on a pupil several
  millimetres across needs thousands of samples per axis.
- Measuring the central energy inside the present shader: it cost 1.3 ms more
  with 12 blades.
- Curved blades and dust: a straight scratch is the case that shows its
  direction, and the others can be added beside it.
