// Visibility is traced, not read from the image: a blocker's brightness says nothing about whether it hides the sun.

// [0]: xy = the source's screen UV, z = flare strength in 0..1. [1]: xyz = its exposed irradiance, w = its disc's tangent radius.
// [2]: xyz = the energy of the clean pattern's central pixels, written only with imperfections on.
@group(1) @binding(0) var<storage, read_write> flareState: array<vec4f, 3>;

/** The flare is full strength while the source is this far inside the frame (NDC), and gone at the edge. */
const FLARE_FADE_START: f32 = 0.7;

const DISC_SAMPLES: u32 = 64u;

var<workgroup> seen: array<f32, DISC_SAMPLES>;
/** One central pixel per invocation: `(2 * CORE_HALF_WIDTH)^2` is `DISC_SAMPLES`. */
var<workgroup> coreTerms: array<vec3f, DISC_SAMPLES>;

struct FlareSource {
  direction: vec3f,
  irradiance: vec3f, // of the whole disc, the part under the horizon included
  clipShare: vec4f,
  cosRadius: f32,
  projected: vec3f,
  fade: f32,
}

fn flareSource(direction: vec3f, irradiance: vec4f, cosRadius: f32) -> FlareSource {
  let projected = projectToUv(uni.cam, uni.cam.pos.xyz + direction);
  let ndc = max(abs(projected.x - 0.5), abs(projected.y - 0.5)) * 2.0;
  var fade = 1.0 - smoothstep(FLARE_FADE_START, 1.0, ndc);
  if (projected.z <= 0.5) {
    fade = 0.0;
  }
  return FlareSource(direction, irradiance.xyz / max(irradiance.w, 1e-6), irradiance, cosRadius, projected, fade);
}

/** One flare, from whichever of the sun and moon gives the stronger one here; one per bright source is issue 705. */
fn strongerSource() -> FlareSource {
  let sun = flareSource(uni.sunDirection.xyz, uni.sunIrradiance, SUN_COS_RADIUS);
  let moon = flareSource(uni.moonDirection.xyz, uni.moonIrradiance, MOON_COS_RADIUS);
  if (luminance(moon.irradiance) * moon.fade > luminance(sun.irradiance) * sun.fade) {
    return moon;
  }
  return sun;
}

/** Uniform in solid angle over the disc, in antipodal pairs so a straight edge through the centre hides exactly half. */
fn discDirection(toBody: vec3f, cosRadius: f32, sample: u32) -> vec3f {
  let pair = f32(sample / 2u) + 0.5;
  let below = pair / f32(DISC_SAMPLES / 2u) * (1.0 - cosRadius);
  let phi = pair * PI * (3.0 - sqrt(5.0));
  let side = select(-1.0, 1.0, (sample & 1u) == 1u);
  let across = side * sqrt(below * (2.0 - below)) * vec2f(cos(phi), sin(phi));
  return normalize(onbFromNormal(toBody) * vec3f(across, 1.0 - below));
}

fn unblocked(source: FlareSource, dir: vec3f) -> bool {
  return !discClipped(source.clipShare, dir) && !traceScenePrimary(uni.cam.pos.xyz, dir).hit;
}

@compute @workgroup_size(DISC_SAMPLES)
fn main(@builtin(local_invocation_index) sample: u32) {
  let source = strongerSource();
  let lit = maxComponent(source.irradiance) > 0.0;
  var visible = 0.0;
  if (lit && source.fade > 0.0) {
    visible = select(0.0, 1.0, unblocked(source, discDirection(source.direction, source.cosRadius, sample)));
  }
  seen[sample] = visible;
  let discTanRadius = sqrt(1.0 - source.cosRadius * source.cosRadius) / source.cosRadius;
  let imperfect = (uni.flags & FLAG_LENS_FLARE_IMPERFECTIONS) != 0u;
  if (imperfect) {
    let resolution = vec2f(uni.resolution);
    let tanHalfFov = camTanHalfFov(uni.cam);
    let pupil = SENSOR_HEIGHT / (4.0 * APERTURE_F_NUMBER * tanHalfFov);
    coreTerms[sample] = coreTerm(sample, lensFlareBlades(), source.projected.xy * resolution, pupil, 2.0 * tanHalfFov / resolution.y, discTanRadius);
  }
  workgroupBarrier();
  if (sample != 0u) {
    return;
  }
  var visibleCount = 0.0;
  var core = vec3f(0.0);
  for (var i = 0u; i < DISC_SAMPLES; i++) {
    visibleCount += seen[i];
    if (imperfect) {
      core += coreTerms[i];
    }
  }
  flareState[0] = vec4f(source.projected.xy, visibleCount / f32(DISC_SAMPLES) * source.fade, 0.0);
  flareState[1] = vec4f(source.irradiance * uni.exposure, discTanRadius);
  flareState[2] = vec4f(core, 0.0);
}
