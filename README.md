# web-gi

[![CI](https://github.com/nemolize/web-gi/actions/workflows/ci.yml/badge.svg)](https://github.com/nemolize/web-gi/actions/workflows/ci.yml)
[![Deploy](https://github.com/nemolize/web-gi/actions/workflows/deploy.yml/badge.svg)](https://github.com/nemolize/web-gi/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Real-time global illumination in the browser. Direct and indirect lighting are
both resolved with **ReSTIR** (Reservoir-based Spatio-Temporal Importance
Resampling) on WebGPU compute shaders, with a brute-force path tracer alongside
as the ground-truth reference.

**▶ [Try it live](https://web-gi.nemolize.workers.dev)** — no install, just a
browser with WebGPU (recent Chrome, Edge, or Safari). The page reports the
reason if the API or an adapter is unavailable.

[![Cornell box rendered with ReSTIR DI/GI](docs/images/cornell-box.png)](https://web-gi.nemolize.workers.dev)

<sub>Cornell box, ReSTIR DI + GI. Colour bleeding from the red and green walls,
soft shadows, and multi-bounce indirect light — all resolved in real time.</sub>

## Features

- **ReSTIR DI** — `M` light samples per pixel resampled with RIS, then combined
  with the reprojected reservoir from the previous frame and with reservoirs
  from neighbouring pixels. Visibility is excluded from the RIS target function
  and applied once, on the surviving sample, at shading time.
- **ReSTIR GI** — one indirect bounce per pixel produces a _sample point_
  carrying the radiance it reflects towards the visible point, reused temporally
  and spatially through the reconnection Jacobian, with a visibility ray
  guarding against light leaking between reused pixels.
- **Denoised path tracer** — one path sample per visible surface, accumulated
  temporally and filtered by the same à-trous chain. This is the equal-time
  comparison path: cheaper frames buy more independent samples, while the filter
  sees the same albedo-demodulated illumination representation.
- **Reference path tracer** — no resampling, no denoiser, one path per pixel per
  frame progressively averaged. Use it to check what ReSTIR converges towards.
- **Every stage is an independent toggle** — DI/GI, temporal reuse, spatial
  reuse, the à-trous filter. The contribution of each part is visible on its own.
- **Analytic dielectrics** — the glass scene adds a sphere and two clear cuboids
  with Fresnel reflection, refraction, total internal reflection, and subtle
  transmission tints.

[![Glass sphere and cuboids](docs/images/glass.png)](https://web-gi.nemolize.workers.dev)

<sub>Glass scene: refraction through analytic dielectrics, with the red wall
inverted through the sphere.</sub>

## Controls

[![The renderer UI, with the stats overlay and the control panel](docs/images/ui.png)](https://web-gi.nemolize.workers.dev)

<sub>The overlay reports resolution, frame time and how many frames have
accumulated; the panel holds the per-stage toggles and sliders.</sub>

- **Lighting resolution** (1/2 by default; Full, 1/3 and 1/4 too) lights at a
  fraction of each dimension while keeping geometry at full resolution; see
  [interaction rendering](docs/interaction-rendering.md#reduced-resolution-lighting).
- **Drag** to orbit around the target (`Orbit`) or to turn the view on the spot
  (`Look around`); switch with the selector at the bottom centre of the canvas.
  **Drag with two fingers** to pan, and **pinch** or **scroll** to move the camera forward and back —
  or, with `Pinch` set to `Zoom`, to magnify by narrowing the field of view without moving (spread to zoom in).
  The `Joysticks` setting adds an on-screen move stick (bottom left) and look
  stick (bottom right) with hold buttons to rise and descend beside it, on by
  default on touch devices.
- The panel exposes RIS candidate count, spatial neighbour count and radius, GI
  bounce depth, accumulation window, resolution scale, and exposure. Automatic
  brightness meters the exposure from the frame; glare and lens flare (each can be turned off) only change how the image is shown; the exposure slider applies
  when it is off.
- **Lens flare aperture** (`Circular` by default; `3` to `12 blades` too) sets the shape of the flare's spikes and ghosts: even blade counts give that many spikes, odd counts twice as many, and a circle gives none; see
  [ADR 0023](docs/adr/0023-lens-flare-aperture-diffraction.md).
- **Lens flare imperfections** (off by default) adds the irregular streaks of a few fine scratches on the glass; see
  [ADR 0029](docs/adr/0029-lens-flare-scratches.md).
- **Anti-aliasing** (`FXAA` by default; `Off` and `SMAA` too) filters the
  tone-mapped image on the way to the screen, so it costs no rays and leaves
  the accumulated lighting and the linear capture untouched. Reference PT and
  ReSTIR BDPT already average jittered samples, so the selector is disabled there; see
  [the display stage](docs/architecture.md#display-anti-aliasing). `TAA` is the
  exception to "costs no rays": it traces one extra sub-pixel-jittered primary
  ray per pixel and, while the camera is still, accumulates what the filters
  cannot recover, the coverage of features narrower than a pixel.
- The **Sun** section places the sun by latitude, longitude, date and time of
  day (the clock of the time zone nearest the longitude); scenes with a sun and
  sky respond. The moon is drawn whenever it is up, day or night, and lights the
  scene after dark; the Moon age setting picks the phase.
- **Pins** also show a setting at the top right of the view, for quick changes. Scene and Time of day start pinned; the choice is kept in the browser.
  A section's pin button pins every setting it shows. Scene-specific settings cannot be pinned.
- Settings sections, and their groups among the pins, fold from their headings; the folds are kept in the browser.
- The last scene shown is kept in the browser and opens next time, unless the
  link names a scene or a benchmark.
- A closed room is a box; primary rays cull back-facing surfaces, so the near
  wall becomes a cutaway and the interior stays visible from any angle.

## Scenes

The closed-room scenes use diffuse walls and floors. The open scenes include a
white furnace for checking energy conservation.

| Scene                      | What it is for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cornell box**            | The classic single ceiling emitter and two blocks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Cornell torus knot**     | A procedural triangle mesh on a plinth under the classic ceiling emitter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Glass sphere & cuboids** | Three clear analytic dielectrics with reflected and refracted room detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Two rooms**              | A partition with one doorway: the near half is lit only through the opening and by bounce                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Cove light**             | An upward-facing emitter behind a lip: the room below it is lit by the bounce off the ceiling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Pillars**                | Nine pillars under a broad emitter — overlapping penumbrae and contact regions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Window room**            | The Cornell room with a window: indoor light, indirect light and a sunlit patch from the sun                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Outdoor**                | Open ground with boxes and spheres, lit by the sun and sky alone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Sphere field**           | 208 seeded small spheres and four larger diffuse and glass spheres under daylight                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **White furnace**          | A diffuse sphere with half the linear radiance of its uniform white sky                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Menger sponge**          | A procedural mesh under sun and sky with deep cavities, shadows and interreflection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Sunset dunes**           | Seeded sand ridges under a low sun, with long shadows and an atmospheric sky                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Rooftop city**           | Seeded white towers with saturated red, blue, orange, green and yellow accents under a high sun                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Festival shrine**        | A seeded dusk shrine lit by paper lanterns: a grand gate and cloister, halls and a pagoda, winding ponds and streams with bridges, lilies, stone lanterns and a teahouse island, stone turtle guardians, textured foliage, and rolling hills with boulders and trees, a compact island map ringed by lakes, with rivers running down from the northern mountains and bridges wherever a road meets water, a paved road to the south edge, teal-roofed halls, a bell tower, votive-plaque hall, side shrines, two water mills on hillside brooks, and a market of stalls along the east-west avenue under white and red paper lanterns |
| **Generated terrain**      | A seeded coast and river from the `city-gen` package, lit by the afternoon sun and sky                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **The White Room**         | A window-lit furnished interior ([source and conversion](docs/white-room.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Tokyo Station**          | A kilometre of central Tokyo under sun and sky ([source](docs/tokyo-station.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Shibuya**                | A kilometre of dense, tall blocks around the Scramble Crossing ([source](docs/shibuya.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Shinjuku**               | Nishi-Shinjuku, Kabukicho, and the Docomo tower ([source](docs/shinjuku.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **London**                 | London Bridge, The Shard and the Thames from AccuCities ([source](docs/london.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **New York**               | Grand Central and the Midtown street grid ([source](docs/new-york.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Chicago**                | Downtown towers from lidar, with the river and lake from NHD ([source](docs/chicago.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Berlin**                 | Museum Island to Alexanderplatz from the city's LoD2 buildings ([source](docs/berlin.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **San Francisco**          | A sunset diorama: a hilly peninsula, a red bridge and a bay ([source](docs/san-francisco.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

To share a Generated terrain configuration, open a URL with
`?scene=generatedTerrain&terrainSeed=42&terrainCells=96&terrainRiverWidth=1.25`.
Missing or invalid values use the defaults.

The address bar follows the settings and the camera, so reloading returns to
them. Opening the bare address resets the settings and the camera, and still
reopens the last scene. To hand what is on screen to someone,
press **Copy reproduction URL** in the Navigation section or copy the address.
Opening the URL restores the settings and the camera. Its
`repro` parameter is JSON that also records the canvas size; resize the window
to match it when the framing matters. Accumulated frames are not restored.

## Running locally

Toolchain versions are pinned in `mise.toml` ([mise](https://mise.jdx.dev/)
provisions them with `mise install`).

```bash
pnpm install
pnpm run dev
```

`pnpm run` lists the rest — build, test, `test:e2e`, lint and fix.

Vitest 5 runs source tests in the `dom` project (happy-dom), the workspace
packages' tests in the `packages` project and root tooling tests in the `node`
project. Run one with `pnpm run test --project dom`, `--project packages` or
`--project node`. Test APIs are imported from `vitest` explicitly.

`packages/city-gen` is the private workspace package that generates the terrain
behind **Generated terrain**.

Install Chromium once before running local E2Es: `pnpm exec playwright install chromium`.
CI provides Chromium through its Playwright container and retains failure traces
in the `playwright-test-results` artifact for seven days.

Two things the script names do not tell you:

- `E2E_PREVIEW=1 pnpm run test:e2e` builds first and runs against `wrangler dev`
  instead of the dev server. That is what CI does, and the only way to exercise
  Worker asset serving and the hashed production bundle locally.
- Development builds expose `window.__gi` for scripted measurements and
  renderer comparisons — see
  [manual comparison](docs/benchmarking.md#manual-comparison-in-development-builds).
  WGSL compile errors reach the console with the shader name and `line:column`;
  without that they surface only as invalid-pipeline warnings at dispatch time.

Run the BDPT and GPU diagnostics E2Es on a local hardware GPU:

```bash
CI= E2E_PREVIEW=0 E2E_WEBGPU=1 pnpm run test:e2e --workers=1 'bdpt-.*\.spec\.js' gpu-diagnostics.spec.js
```

`E2E_WEBGPU=1` enables Chromium's unsafe WebGPU flag and selects Metal on macOS.
The command uses the development server for harnesses that import source modules.
Tests skip without an adapter; the spatial-profile tests also need
`timestamp-query`. The hosted CI runner does not provide hardware GPU coverage.

### CI dependency pins

Workflows reference GitHub Actions by readable tag; `.github/workflows/actions.lock`
pins each action, and the actions those actions call, to a commit. CI verifies
the lockfile without modifying files. Run the same check locally with the
[`gh-actions-lock`](https://github.com/github/gh-actions-lock) extension:

```bash
gh actions-lock --verify
```

After changing a `uses:` reference, run `gh actions-lock` to regenerate the
lockfile and commit it. Renovate does not rewrite the tags of actions the
lockfile covers to SHAs, and a bump that leaves the lockfile stale fails the
verify step.

Container images are outside the lockfile: the Playwright image in
`.github/workflows/ci.yml` is pinned by version tag and registry digest.
Renovate's shared preset updates the digest and updates the image together with
the Playwright packages; the E2E job fails when their versions differ. When
changing the image by hand, update both its tag and digest.

### CI workflow audit

[`zizmor`](https://docs.zizmor.sh/) (pinned in `mise.toml`) audits
`.github/workflows` for credential persistence, excessive permissions and
template injection. It never rewrites files and exits non-zero on any finding,
so CI runs the same task as you do:

```bash
GH_TOKEN="$(gh auth token)" mise run zizmor
```

With a token zizmor also runs its online audits; without one it falls back to
offline audits with a warning, so CI always passes `github.token`. zizmor reads
`.github/workflows/actions.lock`, so `unpinned-uses` accepts references the
lockfile covers and flags those in a workflow the lockfile does not list. As of
zizmor 1.32.0 it does not flag an unlocked reference added to a workflow the
lockfile already lists; `gh actions-lock --verify` above catches that one.

## Deployment

`main` deploys to the `web-gi` Worker; each pull request uploads a version to the
separate `web-gi-preview` Worker (`env.preview` in `wrangler.json`) and writes its
stable `pr-<number>` alias URL into the PR description. The conditions live in
`.github/workflows/deploy.yml`, which deploys with the `wrangler` pinned in
`deploy/package.json`.

The repository secret `CLOUDFLARE_API_TOKEN` is an account-owned Cloudflare token
with the `Individual Workers Editor` permission scoped to the `web-gi` Worker only
(**Specified Workers**, **Editor** role). The `preview` environment overrides it
with its own token scoped to the `web-gi-preview` Worker only. A Worker-scoped
token cannot create a Worker or other resources, so create anything new once with
a broader token: `web-gi-preview` has to exist before the first preview upload
(`wrangler deploy --env preview`, once).
`wrangler` must stay at 4.156 or newer: older versions fail after the upload,
reading the account-level `workers.dev` subdomain with this token.

One rule in the workflow is worth stating because the workflow cannot explain itself: fork
and Dependabot pull requests are **deliberately** skipped rather than broken.
Neither can read the Cloudflare token, so a deploy step would fail on every such
PR; skipping keeps that signal honest.

## Technical details

- [Pipeline and architecture](docs/architecture.md) — the per-frame pass order,
  scene representation, and accumulation behaviour.
- [Benchmark methodology](docs/benchmarking.md) — the equal-time comparison
  presets, how a verdict is decided, and why the tie threshold is provisional.
- [Spatial reuse is bounded in world units](docs/spatial-reuse.md) — a unit
  mismatch that let reuse reach across the room, and the fix.
- [ADR 0001: no selectable anti-aliasing search range](docs/adr/0001-no-aa-search-range-option.md)
  — why FXAA and SMAA keep one fixed search distance.
- [ADR 0002: angle-based smoothing during mesh conversion](docs/adr/0002-angle-based-mesh-normals.md)
  — where converters can smooth neighbouring faces and preserve sharp edges.
- [ADR 0003: water ripples are filtered by the pixel footprint](docs/adr/0003-water-ripple-prefiltering.md)
  — why distant ripples fade and the sun's reflection widens in their place.
- [ADR 0004: Chicago's buildings are derived from lidar](docs/adr/0004-buildings-from-lidar.md)
  — which corrections turn the point cloud into buildings, and what remains.
- [ADR 0005: water ripples are a spread of many waves](docs/adr/0005-water-ripple-spectrum.md)
  — why three waves drew stripes across the sun's reflection.
- [ADR 0006: buildings on sloped ground](docs/adr/0006-buildings-on-sloped-ground.md)
  — how San Francisco's footprints stand on hills steeper than the real ones.
- [ADR 0007: Berlin's TV Tower and cathedral dome are modelled by hand](docs/adr/0007-berlin-landmarks-by-hand.md)
  — why the two landmarks replace or extend the source buildings, and what is
  still missing.
- [ADR 0008: Berlin's roof tiles are drawn larger than life](docs/adr/0008-berlin-roof-tiles-oversized.md)
  — why a tile is 1.25 m across.
- [ADR 0009: Berlin is drawn stylised over its real layout](docs/adr/0009-berlin-stylised-look.md)
  — which colours, windows and trees are invented, and what they cost.
- [ADR 0011: Chicago's lawns and park landmarks](docs/adr/0011-chicago-park-ground.md)
  — where the lawns come from, and what was built by hand.
- [ADR 0012: a failed triangulation is retried turned](docs/adr/0012-earcut-quarter-turns.md)
  — why mesh conversion tries a polygon at each quarter turn.
- [ADR 0013: Chicago's facades are invented](docs/adr/0013-chicago-facades.md)
  — what textures the walls and roofs, and what is made up.
- [ADR 0014: Chicago's roads](docs/adr/0014-chicago-roads.md)
  — how centrelines get a width and markings, and what is approximate.
- [ADR 0026: no civil time zones, daylight saving or local calendars](docs/adr/0026-no-civil-time-or-local-calendars.md)
  — why the clock does not follow the time kept at a place.

## Known limitations

- The `M`-weighted reuse combination is **biased**, and the visibility test that
  rejects GI candidates is not reflected in the 1/Z normalisation. The measured
  residual sits well under a percent of luminance in either direction — see
  [Known bias](docs/architecture.md#known-bias).
- ReSTIR reservoirs are restricted to **diffuse vertices**. Glass is evaluated
  as delta paths at shading time and never stored in a reservoir.
- **Which renderer wins depends on the condition, so any claim about it has to
  name one** — see the [recorded runs](docs/benchmarking.md#how-a-verdict-is-decided).
- The à-trous filter ships as a texture-backed pass. A workgroup-tiled variant
  exists behind `?atrous=tiled`, but it measured slower on the device it was
  written for and needs more workgroup storage than WebGPU guarantees, so it
  stays an opt-in experiment rather than the default.

## References

- Bitterli et al., _Spatiotemporal reservoir resampling for real-time ray tracing with dynamic direct lighting_, SIGGRAPH 2020
- Ouyang et al., _ReSTIR GI: Path Resampling for Real-Time Path Tracing_, HPG 2021
- Schied et al., _Spatiotemporal Variance-Guided Filtering_, HPG 2017

## License

MIT
