// Visibility is traced, not read from the image: a blocker's brightness says nothing about whether it hides the sun.

// [0]: xy = the sun's screen UV, z = flare strength in 0..1. [1]: xyz = the sun's exposed irradiance, w = its disc's tangent radius.
@group(1) @binding(0) var<storage, read_write> flareState: array<vec4f, 2>;

/** The flare is full strength while the sun is this far inside the frame (NDC), and gone at the edge. */
const FLARE_FADE_START: f32 = 0.7;

/** One per invocation; a partly covered disc steps in units of one over this. */
const DISC_SAMPLES: u32 = 64u;

var<workgroup> seen: array<f32, DISC_SAMPLES>;

/** Uniform in solid angle over the disc, in antipodal pairs so a straight edge through the centre hides exactly half. */
fn discDirection(sample: u32) -> vec3f {
  let pair = f32(sample / 2u) + 0.5;
  let below = pair / f32(DISC_SAMPLES / 2u) * (1.0 - SUN_COS_RADIUS);
  let phi = pair * PI * (3.0 - sqrt(5.0));
  let side = select(-1.0, 1.0, (sample & 1u) == 1u);
  let across = side * sqrt(below * (2.0 - below)) * vec2f(cos(phi), sin(phi));
  return normalize(onbFromNormal(uni.sunDirection.xyz) * vec3f(across, 1.0 - below));
}

/** Drawn (above the horizon where the atmosphere clips the disc, as in `primarySkyRadiance`) and hit by nothing a camera ray sees. */
fn unblocked(dir: vec3f) -> bool {
  let partlyUp = uni.sunIrradiance.w < 1.0;
  return (!partlyUp || dir.y >= 0.0) && !traceScenePrimary(uni.cam.pos.xyz, dir).hit;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(local_invocation_index) sample: u32) {
  let projected = projectToUv(uni.cam, uni.cam.pos.xyz + uni.sunDirection.xyz);
  let lit = maxComponent(uni.sunIrradiance.xyz) > 0.0;
  let ndc = max(abs(projected.x - 0.5), abs(projected.y - 0.5)) * 2.0;
  let fade = 1.0 - smoothstep(FLARE_FADE_START, 1.0, ndc);
  var hit = 0.0;
  if (projected.z > 0.5 && lit && fade > 0.0) {
    hit = select(0.0, 1.0, unblocked(discDirection(sample)));
  }
  seen[sample] = hit;
  workgroupBarrier();
  if (sample != 0u) {
    return;
  }
  var hits = 0.0;
  for (var i = 0u; i < DISC_SAMPLES; i++) {
    hits += seen[i];
  }
  let discIrradiance = uni.sunIrradiance.xyz / max(uni.sunIrradiance.w, 1e-6);
  let sunTanRadius = sqrt(1.0 - SUN_COS_RADIUS * SUN_COS_RADIUS) / SUN_COS_RADIUS;
  flareState[0] = vec4f(projected.xy, hits / f32(DISC_SAMPLES) * fade, 0.0);
  flareState[1] = vec4f(discIrradiance * uni.exposure, sunTanRadius);
}
