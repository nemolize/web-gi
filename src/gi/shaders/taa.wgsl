// Temporal anti-aliasing. Traces one sub-pixel-jittered primary ray per pixel, composites
// `illumination * albedo + emission` for it, and accumulates the result. Lighting and its
// history keep the unjittered G-buffer; only this composite sees the jitter.
// Needs `illumination-fallback.wgsl` prepended.

@group(1) @binding(0) var texIllumination: texture_2d<f32>;
@group(1) @binding(1) var texDepth: texture_2d<f32>;
@group(1) @binding(2) var texNormal: texture_2d<f32>;
@group(1) @binding(3) var texPrevDepth: texture_2d<f32>;
@group(1) @binding(4) var texPrevNormal: texture_2d<f32>;
@group(1) @binding(5) var texHistory: texture_2d<f32>;
@group(1) @binding(6) var outHistory: texture_storage_2d<rgba16float, write>;
@group(1) @binding(7) var outColor: texture_storage_2d<rgba16float, write>;
/** x = TAA_FRESH, TAA_STILL or TAA_MOVING. */
@group(1) @binding(8) var<uniform> taa: vec4u;

const TAA_FRESH: u32 = 0u;
const TAA_STILL: u32 = 1u;
const TAA_MOVING: u32 = 2u;

/** Samples averaged with equal weight; later ones blend at 1 / this. */
const TAA_MAX_FRAMES: f32 = 32.0;
/** Length of the Halton jitter sequence; it matches `TAA_MAX_FRAMES`. */
const TAA_SEQUENCE: u32 = 32u;
/** The sample counter in the history's alpha wraps here, below where half floats stop holding integers. */
const TAA_COUNTER_WRAP: f32 = 1024.0;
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

/** Sub-pixel offset in [-0.5, 0.5) for the `count`-th sample of a pixel. */
fn jitterOf(count: f32) -> vec2f {
  let index = u32(count) % TAA_SEQUENCE + 1u;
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

/** The previous frame's accumulated composite for a pixel on the same surface; w (the sample count) is 0 when there is none. */
fn reprojected(pixel: vec2u, x: vec3f, n: vec3f) -> vec4f {
  if (taa.x == TAA_STILL) {
    return textureLoad(texHistory, pixel, 0);
  }
  let uv = projectToUv(uni.prevCam, x);
  if (uv.z <= 0.5 || any(uv.xy < vec2f(0.0)) || any(uv.xy >= vec2f(1.0))) {
    return vec4f(0.0);
  }
  let source = min(vec2u(uv.xy * vec2f(uni.resolution)), uni.resolution - vec2u(1u));
  let depth = textureLoad(texPrevDepth, source, 0).x;
  let normal = textureLoad(texPrevNormal, source, 0).xyz;
  if (!surfaceHit(depth) || dot(normal, n) < NORMAL_TOLERANCE
    || abs(dot(renderSurfacePosition(uni.prevCam, source, depth) - x, n)) > PLANE_TOLERANCE) {
    return vec4f(0.0);
  }
  return textureLoad(texHistory, source, 0);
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
  var settled = taa.x != TAA_FRESH;
  if (taa.x == TAA_MOVING && centreSurface) {
    settled = interior(pixel, centrePosition, centre.xyz, centre.w);
  }
  if (settled && (centreSurface || taa.x == TAA_STILL)) {
    history = reprojected(pixel, centrePosition, centre.xyz);
  }
  let offset = select(vec2f(0.0), jitterOf(history.w), settled);

  let position = vec2f(pixel) + vec2f(0.5) + offset;
  let uv = position / vec2f(uni.resolution);
  let direction = primaryRayDir(uni.cam, vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0));
  var radiance = vec3f(0.0);
  let hit = traceScenePrimary(uni.cam.pos.xyz, direction);
  if (hit.hit) {
    let marker = select(-f32(hit.materialIndex), f32(hit.materialIndex), hit.frontFace);
    var light = illuminationAt(position, hit.pos, hit.normal, marker);
    if (light.w == 0.0) {
      light = vec4f(
        min(fallbackRadiance(pixel, hit.pos, vec4f(hit.normal, marker)), vec3f(MAX_ILLUMINATION)),
        1.0,
      );
    }
    radiance = light.xyz * select(hit.albedo, vec3f(1.0), hit.materialIndex > 0u) + hit.emission;
  } else {
    radiance = primarySkyRadiance(direction);
  }
  radiance = clamp(radiance, vec3f(0.0), vec3f(TAA_MAX_RADIANCE));

  let samples = history.w + 1.0;
  let blended = select(radiance, mix(history.xyz, radiance, 1.0 / min(samples, TAA_MAX_FRAMES)), history.w > 0.0);
  // The wrap is a multiple of the sequence, so the jitter phase carries on.
  let counter = select(samples, samples - (TAA_COUNTER_WRAP - TAA_MAX_FRAMES), samples >= TAA_COUNTER_WRAP);
  textureStore(outHistory, pixel, vec4f(blended, counter));
  textureStore(outColor, pixel, vec4f(blended, 1.0));
}
