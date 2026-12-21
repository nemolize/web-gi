// Temporal anti-aliasing resolve; see docs/architecture.md. Needs `illumination-fallback.wgsl` prepended.

@group(1) @binding(0) var texIllumination: texture_2d<f32>;
@group(1) @binding(1) var texDepth: texture_2d<f32>;
@group(1) @binding(2) var texNormal: texture_2d<f32>;
@group(1) @binding(3) var texPrevDepth: texture_2d<f32>;
@group(1) @binding(4) var texPrevNormal: texture_2d<f32>;
@group(1) @binding(5) var texHistory: texture_2d<f32>;
@group(1) @binding(6) var outHistory: texture_storage_2d<rgba16float, write>;
@group(1) @binding(7) var outColor: texture_storage_2d<rgba16float, write>;
struct TaaParams {
  mode: u32,
  /** 1: the temporal anti-aliasing resolve; 0: it only composites the medium, with no jitter and no surface history. */
  surfaces: u32,
  padding0: u32,
  padding1: u32,
}
@group(1) @binding(8) var<uniform> taaParams: TaaParams;
@group(1) @binding(9) var texEmission: texture_2d<f32>;
// The medium's in-scatter keeps its own history: its samples are far noisier than a pixel's
// surface radiance, and a float32 history can average over many more frames than the half-float one.
@group(1) @binding(10) var texHistoryMedium: texture_2d<f32>;
@group(1) @binding(11) var outHistoryMedium: texture_storage_2d<rgba32float, write>;

const TAA_FRESH: u32 = 0u;
const TAA_STILL: u32 = 1u;
const TAA_MOVING: u32 = 2u;

const TAA_MAX_FRAMES: f32 = 32.0;
/** Most samples a moving frame carries over, which bounds how long a drifted history trails. */
const TAA_MOVING_FRAMES: f32 = 4.0;
const TAA_SEQUENCE: u32 = u32(TAA_MAX_FRAMES);
/** Below the half-float maximum, so a bright sample cannot overflow the history. */
const TAA_MAX_RADIANCE: f32 = 60000.0;
const PLANE_TOLERANCE: f32 = 0.02;
const NORMAL_TOLERANCE: f32 = 0.9;

fn radicalInverse(index: u32, base: u32) -> f32 {
  var rest = index;
  var scale = 1.0;
  var result = 0.0;
  loop {
    if (rest == 0u) {
      break;
    }
    scale /= f32(base);
    result += scale * f32(rest % base);
    rest /= base;
  }
  return result;
}

/** Sub-pixel offset in [-0.5, 0.5) for frame `frame`; any 32 consecutive frames cover the sequence. */
fn jitterOf(frame: u32) -> vec2f {
  let index = frame % TAA_SEQUENCE + 1u;
  return vec2f(radicalInverse(index, 2u), radicalInverse(index, 3u)) - vec2f(0.5);
}

fn onSurface(tap: vec2u, x: vec3f, n: vec3f, marker: f32) -> bool {
  let depth = textureLoad(texDepth, tap, 0).x;
  let normal = textureLoad(texNormal, tap, 0);
  return surfaceHit(depth)
    && abs(normal.w - marker) <= 0.5
    && dot(normal.xyz, n) >= NORMAL_TOLERANCE
    && abs(dot(renderSurfacePosition(uni.cam, tap, depth) - x, n)) <= PLANE_TOLERANCE;
}

/** True when the four neighbours lie on the pixel's own surface, so a silhouette cannot be among them. */
fn interior(pixel: vec2u, x: vec3f, n: vec3f, marker: f32) -> bool {
  let offsets = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
  for (var i = 0; i < 4; i++) {
    let coord = vec2i(pixel) + offsets[i];
    if (any(coord < vec2i(0)) || any(coord >= vec2i(uni.resolution))) {
      continue;
    }
    if (!onSurface(vec2u(coord), x, n, marker)) {
      return false;
    }
  }
  return true;
}

/** Filtered illumination for a hit at `position`, from the render pixels on the same surface; w is 0 when none lies on it. */
fn illuminationAt(position: vec2f, x: vec3f, n: vec3f, marker: f32) -> vec4f {
  let texel = position - vec2f(0.5);
  let base = vec2i(floor(texel));
  let fraction = fract(texel);
  var sum = vec4f(0.0);
  for (var dy = 0; dy < 2; dy++) {
    for (var dx = 0; dx < 2; dx++) {
      let weight = select(1.0 - fraction.x, fraction.x, dx == 1)
        * select(1.0 - fraction.y, fraction.y, dy == 1);
      let coord = base + vec2i(dx, dy);
      if (weight <= 0.0 || any(coord < vec2i(0)) || any(coord >= vec2i(uni.resolution))) {
        continue;
      }
      let tap = vec2u(coord);
      if (onSurface(tap, x, n, marker)) {
        sum += vec4f(textureLoad(texIllumination, tap, 0).xyz, 1.0) * weight;
      }
    }
  }
  return select(vec4f(0.0), vec4f(sum.xyz / sum.w, 1.0), sum.w > 0.0);
}

/** The previous frame's pixel for a point on the same surface; z is 0 when there is none. */
fn historySource(pixel: vec2u, x: vec3f, n: vec3f) -> vec3u {
  if (taaParams.mode == TAA_STILL) {
    return vec3u(pixel, 1u);
  }
  let uv = projectToUv(uni.prevCam, x);
  if (uv.z <= 0.5 || any(uv.xy < vec2f(0.0)) || any(uv.xy >= vec2f(1.0))) {
    return vec3u(0u);
  }
  let source = min(vec2u(uv.xy * vec2f(uni.resolution)), uni.resolution - vec2u(1u));
  let depth = textureLoad(texPrevDepth, source, 0).x;
  let normal = textureLoad(texPrevNormal, source, 0).xyz;
  if (!surfaceHit(depth) || dot(normal, n) < NORMAL_TOLERANCE
    || abs(dot(renderSurfacePosition(uni.prevCam, source, depth) - x, n)) > PLANE_TOLERANCE) {
    return vec3u(0u);
  }
  return vec3u(source, 1u);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= uni.resolution)) {
    return;
  }

  let depth = textureLoad(texDepth, pixel, 0).x;
  let centre = textureLoad(texNormal, pixel, 0);
  let centreSurface = surfaceHit(depth);
  let centrePosition = renderSurfacePosition(uni.cam, pixel, depth);

  // While the camera moves a silhouette pixel cannot reuse history, so it keeps the centre
  // sample and re-accumulates once the camera stops.
  var history = vec4f(0.0);
  var historyMedium = vec4f(0.0);
  var settled = taaParams.mode == TAA_STILL;
  if (taaParams.mode == TAA_MOVING) {
    settled = centreSurface && interior(pixel, centrePosition, centre.xyz, centre.w);
  }
  if (settled && (centreSurface || taaParams.mode == TAA_STILL)) {
    let source = historySource(pixel, centrePosition, centre.xyz);
    if (source.z == 1u) {
      history = textureLoad(texHistory, source.xy, 0);
      historyMedium = textureLoad(texHistoryMedium, source.xy, 0);
    }
  }
  if (taaParams.surfaces == 0u) {
    history.w = 0.0;
  }
  // Nearest-pixel reprojection drifts under a slow pan, so a moving frame trusts history little.
  if (taaParams.mode == TAA_MOVING) {
    history.w = min(history.w, TAA_MOVING_FRAMES);
    historyMedium.w = min(historyMedium.w, TAA_MOVING_FRAMES);
  }
  let offset = select(vec2f(0.0), jitterOf(uni.frame), settled && taaParams.surfaces != 0u);

  let position = vec2f(pixel) + vec2f(0.5) + offset;
  let uv = position / vec2f(uni.resolution);
  let direction = primaryRayDir(uni.cam, vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0));
  var radiance = vec3f(0.0);
  let hit = traceScenePrimary(uni.cam.pos.xyz, direction);
  rngInit(pixel, uni.frame, 14u);
  // Reflection motion persists with a stationary camera and unchanged depth.
  if ((uni.flags & FLAG_HAS_WATER) != 0u && textureLoad(texEmission, pixel, 0).w > 0.5) {
    history.w = min(history.w, 1.0);
  }
  if (hit.hit) {
    let marker = select(-f32(hit.materialIndex), f32(hit.materialIndex), hit.frontFace);
    var light = illuminationAt(position, hit.pos, hit.normal, marker);
    if (light.w == 0.0) {
      light = vec4f(
        min(fallbackRadiance(pixel, hit.pos, vec4f(hit.normal, marker)), vec3f(MAX_ILLUMINATION)),
        1.0,
      );
    }
    let albedo = visibleSurfaceAlbedo(hit, direction);
    radiance = light.xyz * select(albedo, vec3f(1.0), hit.materialIndex > 0u) + hit.emission;
    if (mediumOn()) {
      radiance += mediumWaterReflection(hit, direction, vec3f(1.0), vec3f(1.0), min(u32(rand() * 3.0), 2u));
    } else {
      radiance += visibleWaterReflection(hit, direction);
    }
  } else {
    radiance = primarySkyRadiance(direction);
  }
  var inscatter = vec3f(0.0);
  var keepMedium = false;
  if (mediumOn()) {
    // A still camera refreshes one 8 x 8 tile in four per frame, so whole workgroups skip the sample; the history carries the rest.
    let tile = pixel >> vec2u(3u);
    let turn = (tile.x & 1u) + 2u * (tile.y & 1u);
    let refresh = historyMedium.w <= 0.0 || (uni.frame & 3u) == turn;
    let segment = mediumCameraSegment(direction, hit, refresh);
    radiance = radiance * segment.transmittance;
    inscatter = clamp(segment.inscatter, vec3f(0.0), vec3f(TAA_MAX_RADIANCE));
    keepMedium = !refresh;
  }
  radiance = clamp(radiance, vec3f(0.0), vec3f(TAA_MAX_RADIANCE));

  let count = min(history.w + 1.0, TAA_MAX_FRAMES);
  let blended = select(radiance, mix(history.xyz, radiance, 1.0 / count), history.w > 0.0);
  let countMedium = select(
    min(historyMedium.w + 1.0, max(f32(uni.maxHistory), TAA_MAX_FRAMES)),
    historyMedium.w,
    keepMedium,
  );
  var blendedMedium = select(inscatter, mix(historyMedium.xyz, inscatter, 1.0 / countMedium), historyMedium.w > 0.0);
  if (keepMedium) {
    blendedMedium = historyMedium.xyz;
  }
  textureStore(outHistory, pixel, vec4f(blended, count));
  textureStore(outHistoryMedium, pixel, vec4f(blendedMedium, select(0.0, countMedium, mediumOn())));
  textureStore(outColor, pixel, vec4f(blended + blendedMedium, 1.0));
}
