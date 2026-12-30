# Interaction rendering

**Smooth camera motion** trades temporary spatial detail for faster orbit and
dolly updates in ReSTIR and Denoised PT. It is enabled by default and can be
disabled in Quality & performance.
Each dimension is scaled by **Resolution while moving** (default 50%, which
leaves a quarter of the pixels) after the normal resolution and memory limits
have been applied. The selected resolution returns after **Wait before
restoring** (default 200 ms) without camera movement.

`src/gi/renderer.ts` separates active dimensions from allocation capacity. The
existing textures and reservoirs hold the smaller image in their active region;
dispatches and shader bounds use those dimensions. Reservoirs keep the
allocation width as their row stride, so a size switch moves no data: the
temporal reuse passes look the previous frame up at its own dimensions, accept
only taps on the same surface, and the `accumFrames` counter continues. Temporal
illumination is retained likewise. History that crosses a size switch is
capped by the pixel-count ratio, so a restored full-size pixel does not trust a
shared reduced-size reservoir as much as one from its own frame. The temporal
pass uses the previous dimensions to interpolate the last filtered image, accepting only taps
on the same surface. Reused confidence is capped at 16 frames so interpolated
detail can be replaced by new samples. Scene and transport changes, explicit
resets, and view-dependent glass motion still discard illumination history.
The transition does not rebuild GPU buffers, textures, or bind groups.
On restoration, a snapshot pass saves the last linear radiance, unexposed, into an
idle reference texture before the G-buffer is overwritten. Presentation blends
this snapshot, at the current frame's exposure, into the new full-resolution image over 120 ms, after tone
mapping. Both sides carry the live frame's glare and lens flare, so those
effects do not fade out and back in with the blend. The blend smooths the change
in silhouette coverage as well as illumination. New camera input, settings
changes, and explicit resets cancel the blend. Measurements bypass it.
The canvas backing size changes, and the browser scales its image to the same
CSS rectangle. GPU memory use therefore stays at the full-resolution capacity.

Reference PT and ReSTIR BDPT stay at the selected resolution; BDPT resources
are sized to the render, so a size switch would rebuild them and discard their
history. Performance captures use that
resolution even without timestamp queries. An active image comparison freezes
its dimensions until completion. Camera movement still cancels a comparison.

## Why this approach

The initial desktop heavy-scene profile placed GI generation at about 7.4 ms
and the two spatial reuse passes at about 4.8 ms combined, versus about 1.5 ms
for the three denoising passes. Reducing active pixels reduces work throughout
the chain while preserving transport settings and the settled rendering method.

Other approaches remain candidates for separate measured experiments:

- A BVH or wavefront tracer changes ray traversal or scheduling; the current
  small analytic scenes already use cluster bounds, and spatial reuse remains
  a substantial cost outside path generation.
- Replacing ReSTIR with Denoised PT changes the estimator and its convergence.
  Existing renderer comparisons vary with device and condition; the motion
  policy applies to both without making a new quality-winner claim.
- Reduced-resolution lighting with full-resolution geometry keeps silhouettes
  sharp. It is built, and on by default at 1/2; see
  [Reduced-resolution lighting](#reduced-resolution-lighting).
- Continuous frame-time-driven resolution could address sustained overload
  while stationary, but would need hysteresis and reliable completion timing
  to avoid repeated history resets. This change does not implement a target-FPS
  controller or alter GPU queue pacing.

The accepted cost is softer moving edges. After restoration, previously visible
surfaces refine their inherited illumination instead of starting from a single
sample across the entire screen. Disoccluded pixels still need new samples;
the higher-resolution silhouette and fine detail do not become converged instantly.

## Reduced-resolution lighting

**Lighting resolution** in Quality & performance is on by default at 1/2 and also offers 1/3
and 1/4 of each dimension, or Full. It applies to ReSTIR (not BDPT) and Denoised
PT, both while still and while moving. The G-buffer, albedo and emission stay at
the render size. DI, GI, shading, temporal accumulation and the à-trous filter
run at the chosen fraction of each dimension, rounded up, on a copy of the
top-left pixel of each block. An upsample after the filter blends the
neighbouring lighting pixels that lie on the same surface (material, normal and
plane). A diffuse pixel with no such neighbour borrows from one that only nearly
matches
([ADR 0027](adr/0027-second-pass-surface-match-for-lighting-upsample.md)). A
pixel still without one takes one path sample of its own, with no history, in a
second dispatch that packs those pixels together
([ADR 0028](adr/0028-compacted-upsample-fallback-and-any-hit-last-ray.md)); in
ReSTIR that sample keeps only the terms whose **Direct light** and
**Indirect light** toggles are on.

It is independent of **Smooth camera motion**: with both on, lighting is the
chosen fraction of the reduced size while moving. The motion size switch keeps
lighting history and reservoirs: the reservoir reuse and the temporal pass look
the previous frame up on its own lighting grid (the previous render size divided
by the same fraction, rounded up). Changing **Lighting resolution** itself
still resets them.

The extra textures (the lighting G-buffer copy) and the list of pixels for the
second dispatch exist only below Full, and the DI and GI reservoirs are allocated at the lighting
grid, sized for 1/2 and shared by 1/3 and 1/4. Switching between Full and a
reduced fraction therefore re-allocates the render targets. The render size cap
follows the reservoirs that are allocated: below Full it allows a larger render
size than the device's buffer limits would at Full, within the same
`MAX_RENDER_PIXELS`. With the default WebGPU limits that cap never binds, so
it only guards devices that report smaller limits.

Known costs: contact shadows, hard sun shadows and other detail that does not
follow geometry blur; illumination blurs across creases and small steps where a
pixel borrows from a near match; glass blurs; the à-trous taps are further apart on screen
as the fraction shrinks; features about one pixel wide are lit by their own noisy
samples and can flicker.

In ReSTIR (without the path-tracing fallback), such a pixel also carries the
light whose first bounce hits glass, which its neighbours' reservoirs leave out,
so in glass scenes these pixels can read slightly brighter.

The stats panel shows the lighting size beside the render size, and a **render
targets** list with each render-size texture and buffer's dimensions and bytes
(numbered copies are one row with their total). Scene data, the BDPT runtime's
buffers and the capture texture are not in it. The lighting textures are
allocated for 1/2; 1/3 and 1/4 use a corner of them, so changing the fraction
never reallocates.

### Measurement

Desktop Chrome on Apple Metal, ReSTIR + PT fallback, The White Room, automatic
brightness off at exposure 3. All three configurations followed the same camera
path (yaw ±0.12 rad, period 120 frames), awaiting
`GPUQueue.onSubmittedWorkDone()` after every frame: 40 warm-up frames, then 120
sampled. Medians of three runs in rotating order. _Whole frame at half_ halves
the render size through **Resolution scale**, which dispatches the same sizes as
**Smooth camera motion** at 50% while moving.

| Configuration       | Render size | G-buffer | `di` to `shade` | Temporal + à-trous | Upsample | Frame interval |
| ------------------- | ----------- | -------- | --------------- | ------------------ | -------- | -------------- |
| Full resolution     | 1095×912    | 4.5 ms   | 125 ms          | 1.5 ms             | —        | 131 ms         |
| Whole frame at half | 547×456     | 1.8 ms   | 35 ms           | 0.4 ms             | —        | 36 ms          |
| Lighting at 1/2     | 1095×912    | 4.5 ms   | 35 ms           | 0.4 ms             | 5.3 ms   | 45 ms          |

The lighting G-buffer copy takes 0.1 ms. These are not phone measurements.

Crops from the same point on the path. Rows: drawer handles, a window pull cord,
the edge and shading of an armchair.

![Full resolution, whole frame at half and half-resolution lighting compared](images/half-res-lighting-white-room.png)

Reduced lighting keeps the full-resolution silhouettes that the
whole-frame reduction softens, for about 9 ms more per frame here (1/2 only; 1/3 and 1/4 were not timed). The
one-pixel cord breaks into dashes.

## Desktop measurement, 2026-09-10

Chrome 152, Apple Metal 3, 995×927 CSS viewport, DPR 2. Fixed rendering was
1036×965 pixels; motion rendering was 518×482. Each condition used 30 warm-up
frames followed by five seconds of rendering, awaiting
`GPUQueue.onSubmittedWorkDone()` after every submitted frame. Four paired runs
alternated order. Both conditions alternated the same two nearby camera yaws
(0 and 0.002 radians), keeping camera sampling independent of throughput.
Pass timestamps were off so the shared compute-pass structure was measured.

| ReSTIR settings      | Fixed median per run | Motion median per run | Median reduction |
| -------------------- | -------------------- | --------------------- | ---------------- |
| Default Cornell box  | 8.2 ms               | 2.4 ms                | 71%              |
| Heavy 30-light scene | 17.3–17.4 ms         | 4.7–4.8 ms            | 73%              |

These are submission-through-completion wall times, including command encoding,
GPU work, presentation submission, and completion notification. They are not
display FPS, isolated shader timings, or smartphone measurements. No Android
device was connected for this run. Target-phone frame pacing, thermals, and
perceived transition quality still need device validation.

## Mesh primary visibility by rasterization

Bistro with its foliage alpha masks (574,731 triangles), ReSTIR + PT fallback,
the default camera with its orbit radius scaled by exp(-0.15 * 14) (about 0.12; roofs and aerials, reached by 14 wheel steps while the wheel still changed the radius), 893x1119,
lighting at 1/2, Chrome on Apple Metal, GPU timestamps, median of three runs
(`window.__gi.measurePerformance()`). The first row traced primary rays through
the mesh BVH; the second drew the mesh with a render pass (#511). A masked texel
is discarded in the raster pass's fragment shader, as `intersectMeshTriangle`
rejects it for a ray.

| Primary visibility | G-buffer pass | Mesh raster pass | Frame   |
| ------------------ | ------------- | ---------------- | ------- |
| Traced             | 3.87 ms       | -                | 15.1 ms |
| Rasterized         | 0.07 ms       | 0.26 ms          | 11.5 ms |

Settled frames of the same view differ from the traced ones in 94 of 821,040
pixels by more than 64/255 (mean 0.28/255), aerials included. Rasterisation covers
a pixel centre exactly where a ray accepts a sliver beyond a triangle's edge, so
edge pixels can differ. One camera position on one machine; not a phone.
