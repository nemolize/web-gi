# ADR 0028 - Compacted upsample fallback and an any-hit last ray

- Status: accepted

## Context

Below Full **Lighting resolution**, the pixels no lighting tap stands in for take
a path sample of their own ([ADR 0027](0027-second-pass-surface-match-for-lighting-upsample.md)).
They are thinly spread over the screen, and the last ray of each path looks for
the closest hit although only a miss matters
([#750](https://github.com/nemolize/web-gi/issues/750)).

## Decision

- The upsample lists those pixels in a buffer, and a second, indirect dispatch
  in the same pass traces them 64 to a workgroup.
- `tracePath` asks `traceEnvironmentOccluded` about its last ray, in every method
  that uses it.

Both are kept together. Neither makes the `upsample` pass faster alone.

## Measured

Apple GPU, Metal, headless Chromium, 720x540, lighting 1/4, default cameras,
TAA off. Nine rounds with the order of the builds rotated, each round the median
of three five-second windows. A run is the median of three consecutive rounds,
and a figure is the median of three runs. A difference counts when it is larger
than the spread (max - min) of the runs.

`upsample` pass, ms:

| Scene          | Before | Compaction only | Any-hit only |  Both |
| -------------- | -----: | --------------: | -----------: | ----: |
| The White Room |  2.254 |           2.242 |        2.247 | 2.084 |
| Sponza         |  1.325 |           1.445 |        1.350 | 1.333 |
| Shinjuku       |  1.764 |           1.851 |        1.843 | 1.778 |

Any-hit alone against before, in the other passes that trace `tracePath`, ms,
in the same way (the ReSTIR rows with TAA on):

| Pass                    | The White Room | Sponza         | Shinjuku       |
| ----------------------- | -------------- | -------------- | -------------- |
| Reference PT            | 67.90 -> 57.39 | 52.06 -> 44.34 | 25.19 -> 22.17 |
| Denoised PT `pathTrace` | 5.49 -> 5.14   | 3.84 -> 3.54   | 2.23 -> 2.12   |
| ReSTIR `gi`             | 5.45 -> 5.44   | 3.86 -> 3.82   | 2.05 -> 2.26   |
| ReSTIR `shade`          | 0.91 -> 0.94   | 0.51 -> 0.52   | 0.34 -> 0.35   |
| ReSTIR `taa`            | 10.81 -> 10.43 | 10.77 -> 10.59 | 10.21 -> 10.16 |
| BDPT `bdptResolve`      | 50.24 -> 49.91 | 39.11 -> 39.24 | 19.37 -> 19.97 |

Linear captures at the same start frame, after 1 and 16 frames, are
bit-identical to before for ReSTIR, Denoised PT and Reference PT in these three
scenes and the default one, and for BDPT in these three. BDPT in the default
scene differs between two loads of the unchanged build by as much as it differs
from the changed ones.

### Accepted regression

Shinjuku in ReSTIR: `gi` is 0.21 ms (10%) slower from the any-hit ray, and the
frame with TAA on was slower in all nine rounds (16.36 to 16.60 ms, within the
spread of the runs). It is accepted for the gain in The White Room's `upsample`
and in Reference PT.

## Rejected

- **Either change alone**, by the figures above.
- **Any-hit only in the path tracers.** It keeps the gain where it is largest,
  but leaves the compaction without a measured gain.

## Limits

- Why the two help only together was not investigated.
- Mobile GPUs were not measured, nor the shader compile time.
- The fallback inside TAA is not compacted.
