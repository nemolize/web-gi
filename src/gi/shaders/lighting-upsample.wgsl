// Edge-aware upsample of the filtered, demodulated illumination to the render grid.
// Pixels the lighting grid cannot stand in for are listed for `lighting-fallback.wgsl`.

@group(1) @binding(0) var texFiltered: texture_2d<f32>;
@group(1) @binding(1) var texDepth: texture_2d<f32>;
@group(1) @binding(2) var texNormal: texture_2d<f32>;
@group(1) @binding(3) var outIllumination: texture_storage_2d<rgba32float, write>;

// `groups` are the indirect arguments of the fallback dispatch, one group per 64 listed pixels.
struct FallbackList {
  groups: array<atomic<u32>, 3>,
  count: atomic<u32>,
  pixels: array<u32>,
}
@group(1) @binding(4) var<storage, read_write> fallbackList: FallbackList;

const PLANE_TOLERANCE: f32 = 0.02;
const NORMAL_TOLERANCE: f32 = 0.9;
// Second-pass limit, chosen empirically (docs/adr/0027); it replaces a noisy path sample, never a match.
const LOOSE_NORMAL_TOLERANCE: f32 = 0.5;

struct Tap {
  matched: vec4f,
  nearby: vec4f,
}

/**
 * Lighting pixel `tap` as illumination and weight: `matched` on the same surface, `nearby` on one that
 * may stand in for a diffuse pixel, weighted by how far the two normals agree.
 */
fn tapAt(tap: vec2i, x: vec3f, n: vec3f, material: f32, loosePlane: f32) -> Tap {
  var result = Tap(vec4f(0.0), vec4f(0.0));
  if (any(tap < vec2i(0)) || any(tap >= vec2i(lightingResolution()))) {
    return result;
  }
  let source = representativePixel(vec2u(tap));
  let depth = textureLoad(texDepth, source, 0).x;
  let normal = textureLoad(texNormal, source, 0);
  let alignment = dot(normal.xyz, n);
  if (!surfaceHit(depth) || abs(normal.w - material) > 0.5 || alignment < LOOSE_NORMAL_TOLERANCE) {
    return result;
  }
  let toSource = renderSurfacePosition(uni.cam, source, depth) - x;
  let offPlane = abs(dot(toSource, n));
  if (offPlane > loosePlane) {
    return result;
  }
  let illumination = vec4f(textureLoad(texFiltered, tap, 0).xyz, 1.0);
  // Glass and mirrors show a direction, not an irradiance, so they may not borrow.
  // The tap's plane too: the pixel's alone passes a turned surface far behind a grazing one.
  if (markerIsDiffuse(material) && abs(dot(toSource, normal.xyz)) <= loosePlane) {
    result.nearby = illumination * alignment;
  }
  if (offPlane <= PLANE_TOLERANCE && alignment >= NORMAL_TOLERANCE) {
    result.matched = illumination;
  }
  return result;
}

fn upsampled(pixel: vec2u, x: vec3f, n: vec3f, material: f32) -> vec4f {
  let divisor = lightingDivisor();
  let base = vec2i(pixel / vec2u(divisor));
  let fraction = vec2f(pixel % vec2u(divisor)) / f32(divisor);
  // One lighting pixel is the spacing of the taps, so the plane limit grows with it.
  let loosePlane = max(PLANE_TOLERANCE, worldPerPixel(uni.cam, surfaceDepth(uni.cam, x)));
  var sum = vec4f(0.0);
  for (var dy = 0; dy < 2; dy++) {
    for (var dx = 0; dx < 2; dx++) {
      let weight = select(1.0 - fraction.x, fraction.x, dx == 1)
        * select(1.0 - fraction.y, fraction.y, dy == 1);
      if (weight > 0.0) {
        sum += tapAt(base + vec2i(dx, dy), x, n, material, loosePlane).matched * weight;
      }
    }
  }
  if (sum.w > 0.0) {
    return vec4f(sum.xyz / sum.w, 1.0);
  }
  var nearby = vec4f(0.0);
  for (var dy = -1; dy <= 2; dy++) {
    for (var dx = -1; dx <= 2; dx++) {
      let offset = vec2f(f32(dx), f32(dy)) - fraction;
      let tap = tapAt(base + vec2i(dx, dy), x, n, material, loosePlane);
      let falloff = 1.0 / (1.0 + dot(offset, offset));
      sum += tap.matched * falloff;
      nearby += tap.nearby * falloff;
    }
  }
  if (sum.w > 0.0) {
    return vec4f(sum.xyz / sum.w, 1.0);
  }
  if (nearby.w > 0.0) {
    return vec4f(nearby.xyz / nearby.w, 1.0);
  }
  return vec4f(0.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= uni.resolution)) {
    return;
  }
  let depth = textureLoad(texDepth, pixel, 0).x;
  if (!surfaceHit(depth)) {
    textureStore(outIllumination, pixel, vec4f(0.0));
    return;
  }
  let x = renderSurfacePosition(uni.cam, pixel, depth);
  let packedNormal = textureLoad(texNormal, pixel, 0);
  let result = upsampled(pixel, x, packedNormal.xyz, packedNormal.w);
  if (result.w > 0.0) {
    textureStore(outIllumination, pixel, result);
    return;
  }

  let slot = atomicAdd(&fallbackList.count, 1u);
  fallbackList.pixels[slot] = pixel.x | (pixel.y << 16u);
  if (slot % 64u == 0u) {
    atomicAdd(&fallbackList.groups[0], 1u);
  }
}
