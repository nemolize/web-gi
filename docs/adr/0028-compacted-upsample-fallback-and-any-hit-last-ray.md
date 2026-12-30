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

`upsample` pass, ms, with the spread in brackets:

| Scene          | Before        | Compaction only | Any-hit only  | Both          |
| -------------- | ------------- | --------------- | ------------- | ------------- |
| The White Room | 2.254 (0.022) | 2.242 (0.168)   | 2.247 (0.130) | 2.084 (0.093) |
| Sponza         | 1.325 (0.023) | 1.445 (0.031)   | 1.350 (0.013) | 1.333 (0.075) |
| Shinjuku       | 1.764 (0.059) | 1.851 (0.061)   | 1.843 (0.058) | 1.778 (0.053) |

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
scene is not reproducible across loads, so it compares nothing: two loads of the
unchanged build differ in 190,901 to 239,399 of 260,338 pixels (largest
difference 0.021 to 0.052), and the unchanged against a changed build in 181,545
to 244,310 (0.032 to 0.048).

### Re-measured on the final code

The same machine and method at a quieter time, with spreads of at most 0.017 ms
in `upsample`, ReSTIR, TAA off, in ms. "Split" keeps the closest hit for the
last ray of `gi` and `shade` through a runtime test of `fromCamera`.

| Pass, scene        | Before |   Kept |  Split |
| ------------------ | -----: | -----: | -----: |
| `upsample`, White  |  2.256 |  2.085 |  2.080 |
| `upsample`, Sponza |  1.321 |  1.331 |  1.334 |
| `upsample`, Shinj. |  1.718 |  1.745 |  1.749 |
| `gi`, White        |  5.748 |  5.719 |  6.118 |
| `gi`, Sponza       |  4.158 |  4.038 |  4.437 |
| `gi`, Shinj.       |  2.307 |  2.480 |  2.587 |
| Frame, White       | 11.804 | 11.613 | 11.959 |
| Frame, Sponza      |  8.656 |  8.552 |  8.954 |
| Frame, Shinj.      |  7.255 |  7.473 |  7.570 |

### Accepted regression

[#750](https://github.com/nemolize/web-gi/issues/750) keeps a change only if no
scene gets slower. The pair fails that on the second measurement: `upsample` is
0.010 ms slower in Sponza and 0.027 ms in Shinjuku. In Shinjuku, ReSTIR's `gi`
is also 0.17 ms slower and the frame 0.22 ms (3%). The owner kept both anyway,
for The White Room's `upsample`, the shorter frame in two of the three scenes and
the gain in Reference PT.

## Rejected

- **Either change alone**, by the figures above.
- **The split above.** It made `gi` slower than before in all three scenes.
- **Any-hit only in the path tracers.** It keeps the gain where it is largest,
  but leaves the compaction without a measured gain.

## Limits

- Why the two help only together was not investigated.
- Mobile GPUs were not measured, nor the shader compile time.
- The fallback inside TAA is not compacted.
