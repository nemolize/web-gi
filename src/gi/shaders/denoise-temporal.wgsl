// Temporal accumulation of the demodulated illumination.
//
// Diffuse irradiance does not depend on the eye, so its history survives camera
// motion and is rejected only on disocclusion. Glass scenes reset this history
// from the CPU because their reflected and refracted radiance is view-dependent.

@group(1) @binding(0) var texIllumination: texture_2d<f32>;
@group(1) @binding(1) var texDepth: texture_2d<f32>;
@group(1) @binding(2) var texNormal: texture_2d<f32>;
@group(1) @binding(3) var texPrevDepth: texture_2d<f32>;
@group(1) @binding(4) var texPrevNormal: texture_2d<f32>;
@group(1) @binding(5) var texHistory: texture_2d<f32>;
@group(1) @binding(6) var outHistory: texture_storage_2d<rgba32float, write>;
@group(1) @binding(7) var texPreviousFiltered: texture_2d<f32>;
@group(1) @binding(8) var texEmission: texture_2d<f32>;

const PLANE_TOLERANCE: f32 = 0.02;
const NORMAL_TOLERANCE: f32 = 0.9;
/** History length below which a sample is still checked against its neighbours. */
const FIREFLY_HISTORY: f32 = 8.0;
const FIREFLY_SIGMA: f32 = 3.0;
/** Stands in for "no ceiling", above any luminance the shading pass can emit. */
const NO_CEILING: f32 = 1e20;

/** History length kept once interpolation has blurred it: chosen empirically, no fixed source (docs/adr/0015). */
const INTERPOLATED_HISTORY_CAP: f32 = 16.0;
/** Sum of squared bilinear weights when all four taps weigh the same. */
const EVEN_TAPS_WEIGHT_SQUARES: f32 = 0.25;

/**
 * Previous frame's history at `uv`, bilinearly resampled over the taps on the same surface.
 * After a resize it reads the filtered output and always caps the length; at the same size it
 * reads the raw accumulation and caps it by how far the fetch is from a single exact tap.
 */
/** The G-buffer's material marker is the material index, negated on a back face. */
fn markerIsMirror(marker: f32) -> bool {
  return isMirror(u32(abs(marker) + 0.5));
}

fn reprojectedHistory(uv: vec2f, x: vec3f, n: vec3f, material: f32, resized: bool) -> vec4f {
  let previousLighting = lightingResolutionOf(uni.previousResolution);
  let texel = lightingTexelAt(uv, uni.previousResolution);
  let origin = vec2i(floor(texel));
  let fraction = fract(texel);
  var sum = vec4f(0.0);
  var weightSum = 0.0;
  var weightSquares = 0.0;
  for (var dy = 0; dy < 2; dy++) {
    for (var dx = 0; dx < 2; dx++) {
      let coord = origin + vec2i(dx, dy);
      if (any(coord < vec2i(0)) || any(coord >= vec2i(previousLighting))) {
        continue;
      }
      let depth = textureLoad(texPrevDepth, coord, 0).x;
      let previous = textureLoad(texPrevNormal, coord, 0);
      let normal = previous.xyz;
      let position = surfacePositionAt(uni.prevCam, representativePixel(vec2u(coord)), depth, uni.previousResolution);
      if (!surfaceHit(depth) || markerIsMirror(previous.w) != markerIsMirror(material) || dot(normal, n) <= NORMAL_TOLERANCE
        || abs(dot(position - x, n)) >= PLANE_TOLERANCE) {
        continue;
      }
      let weight = select(1.0 - fraction.x, fraction.x, dx == 1)
        * select(1.0 - fraction.y, fraction.y, dy == 1);
      var tap: vec4f;
      if (resized) {
        tap = textureLoad(texPreviousFiltered, coord, 0);
      } else {
        tap = textureLoad(texHistory, coord, 0);
      }
      sum += vec4f(tap.xyz, abs(tap.w)) * weight;
      weightSum += weight;
      weightSquares += weight * weight;
    }
  }
  if (weightSum <= 1e-6) {
    return vec4f(0.0);
  }
  let history = sum / weightSum;
  // Interpolated samples are correlated; cap confidence so new detail can converge.
  // Raw weights, not renormalised ones: a lone surviving tap of weight 0.25 is no exact fetch.
  let sharpness = clamp((weightSquares - EVEN_TAPS_WEIGHT_SQUARES) / (1.0 - EVEN_TAPS_WEIGHT_SQUARES), 0.0, 1.0);
  let cap = select(mix(INTERPOLATED_HISTORY_CAP, history.w, sharpness), INTERPOLATED_HISTORY_CAP, resized);
  return vec4f(history.xyz, min(history.w, cap));
}

// Excluding the centre prevents an outlier from raising its own ceiling;
// a zero ceiling is ignored so dark neighbours cannot erase a valid estimate.
fn neighbourhoodCeiling(pixel: vec2u, x: vec3f, n: vec3f, material: f32) -> f32 {
  var sum = 0.0;
  var sumSquares = 0.0;
  var count = 0.0;
  for (var dy = -1; dy <= 1; dy = dy + 1) {
    for (var dx = -1; dx <= 1; dx = dx + 1) {
      if (dx == 0 && dy == 0) {
        continue;
      }
      let coord = vec2i(pixel) + vec2i(dx, dy);
      if (coord.x < 0 || coord.y < 0
        || coord.x >= i32(lightingResolution().x) || coord.y >= i32(lightingResolution().y)) {
        continue;
      }
      let tap = vec2u(coord);
      let tapDepth = textureLoad(texDepth, tap, 0).x;
      let tapPacked = textureLoad(texNormal, tap, 0);
      let tapNormal = tapPacked.xyz;
      let tapPosition = surfacePosition(uni.cam, tap, tapDepth);
      if (!surfaceHit(tapDepth)
        || markerIsMirror(tapPacked.w) != markerIsMirror(material)
        || dot(tapNormal, n) < NORMAL_TOLERANCE
        || abs(dot(tapPosition - x, n)) > PLANE_TOLERANCE) {
        continue;
      }
      let tapLuminance = luminance(textureLoad(texIllumination, tap, 0).xyz);
      sum += tapLuminance;
      sumSquares += tapLuminance * tapLuminance;
      count += 1.0;
    }
  }
  if (count < 2.0) {
    return NO_CEILING;
  }
  let mean = sum / count;
  let variance = max(sumSquares / count - mean * mean, 0.0);
  let ceiling = mean + FIREFLY_SIGMA * sqrt(variance);
  return select(ceiling, NO_CEILING, ceiling <= 0.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= lightingResolution())) {
    return;
  }

  let depth = textureLoad(texDepth, pixel, 0).x;
  if (!surfaceHit(depth)) {
    let fresh = select(vec3f(0.0), textureLoad(texIllumination, pixel, 0).xyz, (uni.flags & FLAG_BDPT) != 0u);
    textureStore(outHistory, pixel, vec4f(fresh, 1.0));
    return;
  }
  let x = surfacePosition(uni.cam, pixel, depth);
  let packedNormal = textureLoad(texNormal, pixel, 0);
  let n = packedNormal.xyz;
  let animatedWater = (uni.flags & (FLAG_BDPT | FLAG_HAS_WATER)) == (FLAG_BDPT | FLAG_HAS_WATER)
    && textureLoad(texEmission, pixel, 0).w > 0.5;
  let current = textureLoad(texIllumination, pixel, 0).xyz;

  var history = vec3f(0.0);
  var historyLength = 0.0;

  if (uni.historyFrames > 0u) {
    let uv = projectToUv(uni.prevCam, x);
    if (uv.z > 0.5) {
      let stored = reprojectedHistory(uv.xy, x, n, packedNormal.w, any(uni.previousResolution != uni.resolution));
      history = stored.xyz;
      historyLength = stored.w;
    }
  }

  // A disoccluded pixel carries a one-sample estimate, and on a silhouette the
  // a-trous pass cannot rescue it: its own edge-stopping weights reject the taps
  // across the edge, so an outlier survives as a firefly that tracks the
  // geometry. Bound it by the surface's own neighbours until history is deep
  // enough to have averaged it away on its own. With the denoiser off nothing
  // downstream needs the bound, and it would darken the early mean.
  // The threshold has to follow `maxHistory` too: `historyLength` saturates
  // there, so a window shorter than FIREFLY_HISTORY would leave the clamp on
  // for good and bias the steady state dark.
  var sample = current;
  if (!animatedWater && (uni.flags & FLAG_DENOISE) != 0u
    && historyLength < min(FIREFLY_HISTORY, f32(max(uni.maxHistory, 1u)))) {
    let ceiling = neighbourhoodCeiling(pixel, x, n, packedNormal.w);
    let sampleLuminance = luminance(sample);
    if (sampleLuminance > ceiling) {
      sample *= ceiling / sampleLuminance;
    }
  }

  let maxFrames = f32(max(uni.maxHistory, 1u));
  let frames = min(historyLength + 1.0, select(maxFrames, min(maxFrames, 2.0), animatedWater));
  let blended = mix(history, sample, 1.0 / frames);
  textureStore(outHistory, pixel, vec4f(blended, select(frames, -frames, animatedWater)));
}
