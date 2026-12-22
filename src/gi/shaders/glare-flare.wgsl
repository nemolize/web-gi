// No ray is traced: the disc's pixels in the linear image are the test, so anything in front of the sun takes the flare with it.

@group(1) @binding(0) var texColor: texture_2d<f32>;
@group(1) @binding(1) var texAlbedo: texture_2d<f32>;
@group(1) @binding(2) var texEmission: texture_2d<f32>;
// [0]: xy = the sun's screen UV, z = flare strength in 0..1. [1]: xyz = the sun's exposed irradiance, w = its disc's tangent radius.
@group(1) @binding(3) var<storage, read_write> flareState: array<vec4f, 2>;

/** The flare is full strength while the sun is this far inside the frame (NDC), and gone at the edge. */
const FLARE_FADE_START: f32 = 0.7;

/** A disc sample is unblocked when the image holds at least this share of what the unblocked disc draws there: the margin covers the texel's own filtering, not a blocker, which holds almost none of it. */
const DISC_VISIBLE_FRACTION: f32 = 0.5;

var<workgroup> seen: array<f32, 64>;
var<workgroup> counted: array<f32, 64>;

fn exposedRadiance(pixel: vec2u) -> vec3f {
  let color = textureLoad(texColor, pixel, 0).xyz;
  if ((uni.flags & FLAG_REFERENCE) != 0u || colorIsComposited()) {
    return color * uni.exposure;
  }
  return (color * textureLoad(texAlbedo, pixel, 0).xyz + textureLoad(texEmission, pixel, 0).xyz) * uni.exposure;
}

/** The drawn disc's radial profile at `offset` pixels from its centre (`primarySkyRadiance`), 0 outside the disc. */
fn discProfile(offset: vec2f, radius: f32) -> f32 {
  let outward = dot(offset, offset) / (radius * radius);
  return select(0.0, pow(1.0 - outward, SUN_DISC_PROFILE_POWER), outward < 1.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(local_invocation_id) lid: vec3u) {
  let slot = lid.y * 8u + lid.x;
  let projected = projectToUv(uni.cam, uni.cam.pos.xyz + uni.sunDirection.xyz);
  let lit = maxComponent(uni.sunIrradiance.xyz) > 0.0;
  let ndc = max(abs(projected.x - 0.5), abs(projected.y - 0.5)) * 2.0;
  let resolution = vec2f(uni.resolution);
  let sunTanRadius = sqrt(1.0 - SUN_COS_RADIUS * SUN_COS_RADIUS) / SUN_COS_RADIUS;
  let trueRadius = sunTanRadius / camTanHalfFov(uni.cam) * resolution.y * 0.5;
  let radiusPixels = max(trueRadius, 1.5);
  let offset = ((vec2f(lid.xy) + 0.5) / 4.0 - vec2f(1.0)) * radiusPixels;
  let inside = projected.z > 0.5 && lit && length(offset) <= radiusPixels;
  let discIrradiance = uni.sunIrradiance.xyz / max(uni.sunIrradiance.w, 1e-6);
  let discRadiance = discIrradiance / SUN_SOLID_ANGLE;
  var hit = 0.0;
  var weight = 0.0;
  if (inside) {
    let point = clamp(projected.xy * resolution + offset, vec2f(0.0), resolution - vec2f(1.0));
    weight = select(0.0, 1.0, dot(offset, offset) < trueRadius * trueRadius);
    let toPixelCentre = floor(point) + 0.5 - projected.xy * resolution;
    let drawn = luminance(min(discRadiance, vec3f(SUN_DISC_MAX))) * discProfile(toPixelCentre, trueRadius) * uni.exposure;
    hit = select(0.0, weight, luminance(exposedRadiance(vec2u(point))) >= drawn * DISC_VISIBLE_FRACTION);
  }
  seen[slot] = hit;
  counted[slot] = weight;
  workgroupBarrier();
  if (slot != 0u) {
    return;
  }
  var hits = 0.0;
  var total = 0.0;
  for (var i = 0u; i < 64u; i++) {
    hits += seen[i];
    total += counted[i];
  }
  let visible = select(0.0, hits / total, total > 0.0);
  let fade = 1.0 - smoothstep(FLARE_FADE_START, 1.0, ndc);
  flareState[0] = vec4f(projected.xy, visible * fade, 0.0);
  flareState[1] = vec4f(discIrradiance * uni.exposure, sunTanRadius);
}
