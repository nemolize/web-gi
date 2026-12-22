// Automatic exposure metering. Mirrored by `tone.ts`; reads the linear image only.

@group(1) @binding(0) var texColor: texture_2d<f32>;
@group(1) @binding(1) var texAlbedo: texture_2d<f32>;
@group(1) @binding(2) var texEmission: texture_2d<f32>;
// x = the applied exposure, seeded from the slider; y = 1 once metered; z = seconds since the previous presented frame.
@group(1) @binding(3) var<storage, read_write> exposureState: array<f32>;

// From TONE_SAMPLE_SLOT, one (ln luminance, solid-angle weight) pair per sample for the tone curve.
const TONE_SAMPLE_SLOT: u32 = 4u;
const METER_THREADS: u32 = 16u;
const METER_STRIDE: u32 = 4u;
const METER_GRID: f32 = f32(METER_THREADS * METER_STRIDE);
const METER_SLOTS: u32 = METER_THREADS * METER_THREADS;
const METER_LUMINANCE_MIN: f32 = 1e-8;
const METER_LUMINANCE_MAX: f32 = 1e3;
const AUTO_EXPOSURE_MIN: f32 = 0.01;
const AUTO_EXPOSURE_MAX: f32 = 10000.0;
const AUTO_EXPOSURE_TAU_BRIGHTEN: f32 = 0.2;
const AUTO_EXPOSURE_TAU_DARKEN: f32 = 1.0;

var<workgroup> sums: array<f32, METER_SLOTS>;
var<workgroup> weights: array<f32, METER_SLOTS>;

fn meteredRadiance(pixel: vec2u) -> vec3f {
  let color = textureLoad(texColor, pixel, 0).xyz;
  if ((uni.flags & FLAG_REFERENCE) != 0u || colorIsComposited()) {
    return color;
  }
  return color * textureLoad(texAlbedo, pixel, 0).xyz + textureLoad(texEmission, pixel, 0).xyz;
}

// Larson et al. take each sample as the average over about one degree (ADR 0024). A single
// pixel either hits or misses the sun's disc, and the curve jumps with it.
fn cellRadiance(cell: vec2u) -> vec3f {
  let grid = vec2u(METER_THREADS * METER_STRIDE);
  let first = cell * uni.resolution / grid;
  let end = max((cell + vec2u(1u)) * uni.resolution / grid, first + vec2u(1u));
  var sum = vec3f(0.0);
  var count = 0.0;
  for (var y = first.y; y < end.y; y++) {
    for (var x = first.x; x < end.x; x++) {
      let radiance = meteredRadiance(vec2u(x, y));
      if (all(radiance == radiance) && all(abs(radiance) < vec3f(1e30))) {
        sum += max(radiance, vec3f(0.0));
        count += 1.0;
      }
    }
  }
  return sum / max(count, 1.0);
}

@compute @workgroup_size(METER_THREADS, METER_THREADS)
fn main(@builtin(local_invocation_id) lid: vec3u) {
  let slot = lid.y * METER_THREADS + lid.x;
  var sum = 0.0;
  var weight = 0.0;
  for (var j = 0u; j < METER_STRIDE; j++) {
    for (var i = 0u; i < METER_STRIDE; i++) {
      let index = lid.xy * METER_STRIDE + vec2u(i, j);
      let cell = vec2f(index);
      let radiance = cellRadiance(index);
      // Each sample counts by the solid angle it covers, so the metered average is that of the visual field.
      let ray = viewRay(uni.cam, vec2f((cell.x + 0.5) / METER_GRID * 2.0 - 1.0, 1.0 - (cell.y + 0.5) / METER_GRID * 2.0));
      let invLength = inverseSqrt(dot(ray, ray));
      let w = invLength * invLength * invLength;
      // The tone histogram takes each sample as the eye sees it, in cd/m2.
      let seen = luminance(perceivedRgb(radiance * LUMINANCE_PER_UNIT));
      let sampleSlot = TONE_SAMPLE_SLOT + 2u * ((lid.y * METER_STRIDE + j) * u32(METER_GRID) + lid.x * METER_STRIDE + i);
      let counted = seen > 0.0 && seen < 1e30;
      exposureState[sampleSlot] = log(max(select(0.0, seen, counted), WORLD_LUMINANCE_FLOOR));
      exposureState[sampleSlot + 1u] = select(0.0, w, counted);
      let sampleLuminance = luminance(radiance);
      // No signal (a miss, a culled back face, non-finite pixels) is not metered: it would drag the mean to black and over-expose the rest.
      if (sampleLuminance < METER_LUMINANCE_MIN) {
        continue;
      }
      sum += w * log(clamp(sampleLuminance, METER_LUMINANCE_MIN, METER_LUMINANCE_MAX));
      weight += w;
    }
  }
  sums[slot] = sum;
  weights[slot] = weight;
  workgroupBarrier();
  for (var stride = METER_SLOTS / 2u; stride > 0u; stride >>= 1u) {
    if (slot < stride) {
      sums[slot] += sums[slot + stride];
      weights[slot] += weights[slot + stride];
    }
    workgroupBarrier();
  }
  if (slot == 0u) {
    if (weights[0] == 0.0) {
      return;
    }
    let logAverage = sums[0] / weights[0];
    let desired = clamp(AUTO_EXPOSURE_KEY / exp(logAverage), AUTO_EXPOSURE_MIN, AUTO_EXPOSURE_MAX);
    let previous = exposureState[0];
    let metered = exposureState[1] > 0.5 && previous > 0.0;
    let logPrevious = log(max(previous, AUTO_EXPOSURE_MIN));
    let logDesired = log(desired);
    let tau = select(AUTO_EXPOSURE_TAU_DARKEN, AUTO_EXPOSURE_TAU_BRIGHTEN, logDesired < logPrevious);
    let blend = 1.0 - exp(-max(exposureState[2], 0.0) / tau);
    exposureState[0] = select(desired, exp(logPrevious + (logDesired - logPrevious) * blend), metered);
    exposureState[1] = 1.0;
  }
}
