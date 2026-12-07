# Benchmark methodology

How `web-gi` measures ReSTIR against a denoised path tracer, and how a verdict
is decided. All of it runs in the browser from a query string, and the results
are read through `window.__gi` (see below), which exists in the dev server and in
builds made with `VITE_E2E_CAPTURE=1`.

Equal-time figures quoted in these docs come from `preset=matrix`.

The presets use the default **Lighting resolution** (1/2 of each dimension in
ReSTIR and Denoised PT; Reference PT is unaffected), and the automatic runs start
before the panel can be changed, so they cannot be run at Full. Figures recorded
before it became the default were taken with lighting at the render size. Set it
to Full in the panel and call `window.__gi.measurePerformance()` for a run at
Full; the report reads the setting from the panel, not from
`window.__gi.configure`.

## Presets and query strings

Repeatable benchmark runs can start from short query strings:

- `?preset=heavy&mode=restir&measure=auto`
- `?preset=heavy&mode=path-traced&measure=auto`

`preset=heavy` loads a deliberately demanding configuration — many lights (the
**30 lights** scene, which the Scene picker lists only while it is active), a
wide DI candidate count, and several bounces — so the renderers are compared
where the work is, not at defaults. `measure=auto` starts the standard
three-run capture as soon as the renderer is ready. Each run first discards
warmup frames, then samples for at least five seconds, ending on a reported
frame. Warmup ends at 30 frames or 6 seconds, whichever comes first, with a
two-frame minimum, so its wall-clock cost no longer scales with frame duration:
a renderer spending seconds per frame discards a few frames rather than 30. The
budget scales down with the reported frame time, leaving a fast renderer at its
full 30 frames. `sampling.warmupFrames` reports the count actually discarded next to the
`warmupBudgetMs` it ran under. The five seconds excludes warmup, and capture
deadlines adapt to observed frame duration during warmup.
The completed report records the settings of the controls and the URL; changing
them through `window.__gi.configure` is not reflected, so set them through the
controls or the query string.

Nothing is shown on the page. Poll `window.__gi.autoRun()` from a Playwright
script: it returns `{ status: "idle" }` until a run starts, `{ status:
"running", progress }` while it runs (`progress` is the matrix position, or
`null`), then `{ status: "done", report }` with the JSON report as a string, or
`{ status: "error", message }`. To run the standard capture without a URL, call
`await window.__gi.measurePerformance()`; it resolves to `{ capture, report }`
and rejects while an automatic run is in progress. An optional callback receives
warmup and sampling progress. `autoRun()` stays readable if the renderer fails
mid-run, so the error state can still be read.

Equal-time linear-radiance comparisons use similarly short URLs:

- `?preset=matrix`
- `?preset=matrix&scale=0.4`
- `?preset=matrix&samples=32`
- `?preset=matrix&candidates=64`
- `?preset=matrix&bounces=12`
- `?preset=matrix&repeats=8`
- `?preset=matrix&reference=2048`
- `?preset=matrix&duration=10`
- `?preset=probe`
- `?preset=heavy&compare=restir`
- `?preset=heavy&compare=path-traced`

The matrix preset runs the Cornell box and 30-light scene from the front, left,
and right-high views. By default it builds one exact 1,024-frame, GPU-completion-paced
`Reference PT` oracle per view and compares both ReSTIR and Denoised PT against
that shared image for five seconds each. The whole six-case sweep repeats — four
times by default — with repeats outermost, so a case's measurements are spread
across the session rather than taken back to back in one thermal state. The
individual URLs run the same process for one renderer at the default view.
Reports include the camera basis, settings, a-trous variant, frame counts, actual
durations, and linear-radiance error metrics, and are read from
`window.__gi.autoRun()` once its status is `done`. Keep the page visible and
unchanged while the several-minute matrix is running.

`repeats=4`, `8`, or `12` changes the number of full sweeps for `preset=matrix`.
With other budget settings fixed, eight repeats take roughly
twice as long as four, and twelve roughly three times as long. All accepted counts
are even to preserve balanced renderer order. Unsupported values fall back to four
and are omitted from the report URL. Other presets ignore `repeats`. Use additional
repeats to inspect consistency; unanimity alone still does not establish significance.

`reference=1024`, `2048`, or `4096` changes the reference frame budget for
`preset=matrix`. Each paired comparison still shares one oracle, and the
renderer windows and repeat count stay fixed unless `duration` or `repeats` is also
specified. Only the reference work scales with this setting; doubling it does
not double the whole session. Unsupported values fall back to 1,024 and are
omitted from the report URL. Other presets ignore `reference`.

Use this to check whether oracle convergence changes a verdict while keeping
the render settings fixed. The report records `requestedReferenceFrames` and
each comparison's actual `referenceFrames`; retain the URL when comparing runs.
A longer reference alone does not establish the cause of #80's resolution split.

`duration=5`, `10`, or `20` sets each renderer's comparison window in seconds for
`preset=matrix`. Both renderers receive the same time budget, while the reference
frame budget, repeat count, and render settings remain unchanged unless separately
overridden. Unsupported values fall back to five seconds and are omitted from
the report URL. Other presets ignore `duration`.

Use this to compare accumulation over longer windows at fixed resolution. The
report records `requestedDurationMs` and each comparison's actual duration and
frame count. Doubling the window doubles only the timed renderer work; reference
generation and other overhead still contribute to the total session time. This
does not equalize the renderers' frame rates or establish the cause of #80's split.

`preset=probe` runs the same six cases and the same pairing on roughly a tenth of
the wall clock, by cutting the repeat count to **two** and shortening both the
oracle and each renderer's measured window. It is for iterating on a change,
never for recording a verdict: at two repeats a unanimous case is one in two by
chance, so the repeat-to-repeat spread a low-resolution ReSTIR run turns out to
need cannot be separated from noise, and its oracle is below the 512 frames that
already flipped a Relative L2 winner once.

Six parameters override one setting each while leaving the rest of the preset
alone. Each accepts a fixed set of values — the accepted lists live in
`src/gi/settings.ts` — and anything else is ignored, so a run always proceeds at
the preset's own value rather than failing. What ran is recorded in the report's
`url`, which keeps two runs at different settings distinguishable afterwards.

| Override     | Isolates                                            |
| ------------ | --------------------------------------------------- |
| `scale`      | Resolution, raising both renderers' frame rates     |
| `radius`     | The spatial reuse radius, in world units            |
| `samples`    | How many neighbours each spatial pass visits        |
| `tangent`    | How far along a surface an à-trous tap counts       |
| `candidates` | Fresh DI light candidates per pixel per frame       |
| `bounces`    | Path depth for ReSTIR GI, Denoised PT and reference |

`samples` accepts `0`, `1`, `2`, `4`, `8`, `16`, or `32` on both `matrix` and
`probe`; the preset default is `8`. It sets the attempted neighbour count in
both ReSTIR spatial passes; geometry and reservoir validity can reject taps.
Denoised PT and Reference PT do not use these passes. Hold `scale` fixed when
sweeping this budget. It changes both reuse and GPU work, so it does not isolate
frame rate or establish the cause of #80's resolution split.

`candidates` accepts `8`, `16`, `32`, `64`, or `128` on both `matrix` and
`probe`; the preset default is `32`. It changes ReSTIR's direct-light sampling
and its temporal reservoir cap, leaving Denoised PT and the reference oracle
unchanged. Hold `scale` fixed to compare candidate budgets. This changes both
estimator quality and GPU work, so it does not isolate frame rate alone or settle
the resolution-dependent verdict in [#80](https://github.com/nemolize/web-gi/issues/80).

`bounces` accepts `1`, `2`, `3`, `4`, `6`, `8`, or `12` on both `matrix` and
`probe`; the preset default is `6`. It sets `maxBounces` for ReSTIR's GI sample
evaluation. Denoised PT and Reference PT trace with one additional bounce to
match ReSTIR's initial reconnection vertex. Each run builds its reference with
the selected budget. Hold `scale` fixed when sweeping path depth, and retain
the report URL and settings: this changes the light transport being compared
as well as GPU work, so it does not isolate frame rate. Russian roulette can
terminate paths early, so doubling the limit does not imply twice the work.

Three of them exist because a specific question needed separating:

- `samples=0` disables spatial reuse outright — both passes degenerate to a 1/Z
  pass-through. That separates the reuse radius from temporal reprojection as the
  cause of the grazing-angle cases the `radius` run left unexplained.
- `tangent` at its widest value restores the unbounded reach the in-plane term
  replaced, which is what makes the regression measurable rather than asserted.
- `scale` is the throttle [#80](https://github.com/nemolize/web-gi/issues/80)
  asks for: it tests on one machine whether the verdict follows achievable frame
  rate. It does not — the throttled run has the smaller frame advantage and still
  moves the verdict towards path tracing.

Two things vary across repeats so the schedule does not bake in what it is trying
to measure. Run order alternates on the camera index plus the repeat number,
which balances each scene's split of the two orders at an even repeat count —
hence the even default. And each repeat rotates the case order by one, so a scene
does not sit at the same point of every sweep and track elapsed time along with
it.

A matrix report also carries a derived `summary`: the winner of each metric on
each case, tallied both overall and **per scene**. Luminance is scored as
`|ratio - 1|`, since a ratio of 0.9 and one of 1.1 are equally biased.

The per-scene split is the part worth reading — an even overall tally can be two
opposite sweeps. It is also what a hybrid would have to exploit, and the
recorded desktop run offered no such split — its primary-metric winners did not
divide along scene lines, so there was no scene-dependent pattern to build one
around (#43).

## How a verdict is decided

Within one repeat, both renderers meet the _same_ oracle at the _same_ point in
the session, which makes their two errors a matched pair. Each repeat therefore
contributes one symmetric relative difference,

```
2 × (PT_error − ReSTIR_error) / (PT_error + ReSTIR_error)
```

positive where ReSTIR is lower, and the verdict is the median of those. The two
renderers run one after the other rather than simultaneously, so the pairing
cancels what they share — the same oracle, the same repeat block, the same
machine state at that point in the sweep — not order effects or drift within the
pair. Comparing the two renderers' medians separately cancels none of it: those
medians can come from different repeats, so `ReSTIR [1, 100, 101]` against
`PT [2, 3, 200]` makes the median say PT while ReSTIR is in fact lower in two of
the three head-to-heads.

A median difference under **1%** on the primary metric is reported as a tie. That
is a provisional tolerance on a continuous error measure, not a calibrated
perceptual bound, and it is deliberately not applied to the diagnostic metrics —
on a count like `outliers`, 0 against 1 is a 200% difference while 100 against
101 is under 1%, so one threshold cannot mean the same thing across all five.

Each verdict also reports whether it is **unanimous** — whether every repeat put
the winner lower. Read it as a direction-consistency diagnostic, not as
significance: `2/2ⁿ` of runs on renderers that do not differ are unanimous by
chance, which at four repeats is one case in eight, so across six cases seeing at
least one is likelier than not (about 55%). A split verdict is genuinely not
established; a unanimous one is a candidate worth repeating at a higher count.

Relative L2 is the **primary** metric and the report marks it as such. The point
is naming it before the run rather than after: with five metrics on offer, a
verdict picked from whichever came out favourably is a verdict about the picking.
The other four are diagnostic — they say _how_ the images differ, and they
routinely run opposite to the primary one on the same case.

### Reading Relative L2

It divides by the reference value (`src/gi/compare.ts`), so a stray bright sample
where the reference is near black contributes enormously — the ratio is not a
perceptual scale, and a large one can be a handful of pixels rather than a
broadly worse image. Read it beside mean absolute error, which does not have that
sensitivity: when the two disagree by orders of magnitude, the disagreement is
the finding. A
[recorded case](spatial-reuse.md#spatial-reuse-is-bounded-in-world-units) had
Relative L2 move 800× where mean absolute error moved 6×.

When the two do disagree, `relativeByReference` in the report says which
reference brightnesses the term came from: it splits relative L2 into bands that
sum back to the reported figure, each carrying the `from`/`to` bounds it covers.
The band starting at 0.0316 is the one to find first — that is where the
denominator stops behaving like a ratio, so error concentrated below it came
from the epsilon rather than from the render. Read each band's `channels` across
two runs before its error term: a reference that changed migrates channels
between bands, where a render-side change leaves the counts alone and moves only
the error. `referenceDigest` asks the same question directly for repeats of one
case, which build their own oracle: a mismatch means the references differ, and
a match is strong evidence they agree rather than a proof, since the digest is
32 bits. It hashes RGB only, so it is stable across sessions and commits unless
the reference's radiance itself changed.

The completion line shows the relative-L2 split by scene along with how many of
those wins were unanimous, without opening the JSON.

The automatic 1,024-frame reference is the mobile default: it preserved the
decisions a 2,048-frame sweep made, while a 512-frame run changed one Relative L2
winner. Budget the single-pass duration times the repeat count. Use
`reference=2048` or `reference=4096` for longer automatic references, or the
development controls for a one-off reference. The actual frame count is retained
in the report.

**Which renderer wins depends on the condition, so any claim about it has to
name one.** Recorded runs put ReSTIR ahead on Relative L2 on a phone at full
resolution and Denoised PT ahead on a desktop, and also ahead on that same phone
once throttled. What separates them is open (#80): the equal-time reading — the
faster the machine, the further path tracing's larger frame count carries —
predicts the throttled phone should favour ReSTIR, and it does not. A run's own
report is the place to read its figures rather than this page.

## Manual comparison in development builds

Scripted experiments drive `window.__gi` directly. `await
window.__gi.saveReference()` stores a converged `Reference PT`; switch renderers,
then `await window.__gi.compareReferenceAfter(label, durationMs)`: the
accumulator is reset, each submitted frame is allowed to finish, and the result
is captured after at least that long of completed rendering work. The
linear-radiance error is returned without copying the full float image out of the
page.
