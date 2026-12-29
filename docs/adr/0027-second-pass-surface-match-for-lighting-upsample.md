# ADR 0027 - A second, looser surface match before the upsample fallback

- Status: accepted

## Context

Below Full **Lighting resolution**, a render pixel that no lighting pixel
matches takes one path sample of its own. At 1/4 these 1-2% of pixels cost over
a third of the frame
([#699](https://github.com/nemolize/web-gi/issues/699)), and one sample without
history is noisy.

A match asks for the same material, normals within a cosine of 0.9 and at most
0.02 world units off the pixel's tangent plane. Along creases, curved shapes and
steep or distant surfaces, the grid holds a usable neighbour that fails one of
the last two.

## Decision

The upsample keeps that match, and when no lighting pixel passes it, takes a
second one before tracing the path:

- **Normals within 60 degrees** (cosine 0.5), each tap weighted by the cosine.
  It approximates the pixel's irradiance by that of a surface whose hemisphere
  mostly overlaps its own. The limit is chosen empirically, with no derivation.
- **Off the plane by at most one lighting pixel**, never less than 0.02 world
  units, measured against the pixel's plane and against the tap's own. The grid
  cannot resolve illumination below the spacing of its taps, and that spacing in
  world units grows with depth, field of view and the divisor. The pixel's plane
  alone would pass a turned surface far behind a grazing one.

Both passes require the same material, and only diffuse pixels take the second:
glass and mirrors show whatever lies along a reflected or refracted direction,
which a surface turned away does not share. A pixel that passed the first match
has the same value as before.

The second match is a bias: it blurs illumination across creases and small
steps. It replaces only a path sample, which is one noisy value in a frame, or an
average of about 32 once TAA has settled on a still view.

## Measured

Apple Metal, ReSTIR with the path-tracing fallback, 720x540, lighting 1/4,
default camera. Error is the per-pixel mean over RGB of `|I - R| / (R + 0.01)`
on linear radiance against the mean of 16 Full-lighting frames, averaged over 6
frames; 0.01 is chosen empirically. "Worst 3%" is picked from a separate capture
of the old shader. Time is the `upsample` pass, median of 3 runs.

| Scene          | Match      | `upsample` | Whole image | Worst 3% |
| -------------- | ---------- | ---------- | ----------- | -------- |
| The White Room | first only | 5.3 ms     | 0.065       | 0.99     |
| The White Room | both       | 2.3 ms     | 0.046       | 0.48     |
| Sponza         | first only | 2.9 ms     | 0.038       | 0.42     |
| Sponza         | both       | 1.3 ms     | 0.031       | 0.22     |
| Shinjuku       | first only | 2.0 ms     | 0.053       | 1.22     |
| Shinjuku       | both       | 1.7 ms     | 0.055       | 1.22     |
| London         | first only | 3.7 ms     | 0.111       | 2.48     |
| London         | both       | 2.2 ms     | 0.116       | 2.59     |

At lighting 1/3 and 1/2, The White Room and Sponza gained in cost and in both
errors, and Shinjuku gained in cost with its errors about unchanged.

With TAA settled on a still view at 1/4, the worst 3% fell from 0.38 to 0.33 in
The White Room and from 0.19 to 0.18 in Sponza; the whole-image error went from
0.047 to 0.044 and from 0.030 to 0.031.

On a Galaxy Z Fold5 (Adreno, Chrome, folded, 660x1513, lighting 1/4) the
`upsample` time fell from 492 to 106 ms in The White Room, from 250 to 41 ms in
Sponza and from 104 to 62 ms in Shinjuku, and the frame time from 818 to 431 ms,
from 491 to 283 ms and from 211 to 169 ms. Each figure is the mean of 2 runs,
except Shinjuku with the new shader (1 run). No new light leak showed by eye.

### Accepted regressions

- **Shinjuku, whole image**: 0.0534 to 0.0545 with the old shader (mean 0.0541,
  6 runs) and 0.0536 to 0.0560 with the new one (mean 0.0554, 6 runs), about 2%
  higher.
- **London (river), whole image**: 0.111 (2 runs) to 0.116, about 5% higher, and
  about 7% with TAA on (1 run each). The cosine limit causes it, and the error
  map shows it scattered over building edges, with no band along the water.

Both are accepted for the lower cost, the lower error indoors and the lower
flicker of the worst 3% (in Shinjuku, mean standard deviation over the 6 frames
from 0.038 to 0.028; in London, from 0.060 to 0.044).

## Rejected

The figures in this list were taken with only the pixel's plane tested.

- **Loosening the only match** to 0.05 off the plane and a cosine of 0.5. It is
  as cheap and flickers less in Shinjuku, but changes pixels that already
  matched, and the Shinjuku whole-image error rose from 0.053 to 0.059.
- **A second match that keeps the 0.02 plane limit.** No clear difference
  (Shinjuku 0.056 against 0.054, single captures); one lighting pixel is kept
  because it follows the tap spacing.
- **A cosine of 0.7** (45 degrees). London's whole-image error rose less (0.114),
  but the `upsample` saving at 1/4 fell from 58% to 46% in The White Room and
  from 55% to 48% in Sponza, and the worst 3% there stayed at 0.60 and 0.25
  instead of 0.48 and 0.22. A cosine of 0.8 saved only 23% in The White Room.
- **Two lighting pixels off the plane.** No measurable gain over one.
- **A two-bounce cap on the fallback path.** A separate bias, followed in
  [#746](https://github.com/nemolize/web-gi/issues/746).

## Limits

- On a mobile GPU the time was measured and the screen looked at, not the error.
- The plane limit has no upper bound, so on distant surfaces it accepts steps as
  large as a lighting pixel there.
- Water faces carry the same material marker as other diffuse surfaces; only the
  normal and plane limits keep a bank from borrowing from the water.
