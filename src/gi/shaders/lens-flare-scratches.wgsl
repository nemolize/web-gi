// The scratches on the stop; `lens-flare-scratches.ts` mirrors it and ADR 0029 states the model.

// Scratches as (direction in degrees from screen right towards screen down,
// length as a fraction of the pupil radius, width in metres): a deliberate bias, ADR 0029.
const SCRATCH_COUNT: u32 = 3u;
const SCRATCHES = array<vec3f, SCRATCH_COUNT>(
  vec3f(107.0, 0.34, 4.0e-6),
  vec3f(118.0, 0.2, 3.0e-6),
  vec3f(13.0, 0.14, 6.0e-6),
);
const SCRATCH_PATH_DIFFERENCE: f32 = 1.0e-7;
const CORE_HALF_WIDTH: i32 = 4;

fn scatteredShare(blades: u32, wavelength: f32, pupil: f32) -> f32 {
  var covered = 0.0;
  for (var i = 0u; i < SCRATCH_COUNT; i++) {
    covered += SCRATCHES[i].y * pupil * SCRATCHES[i].z;
  }
  let fill = covered / apertureArea(blades, pupil);
  let shift = sin(PI * SCRATCH_PATH_DIFFERENCE / wavelength);
  return 4.0 * fill * (1.0 - fill) * shift * shift;
}

// Whole multiples of `step` tile the pixel rows, so the energy ignores where the streak falls between them.
fn acrossStreak(x: f32, scale: f32, step: f32, sourceRadius: f32) -> f32 {
  let squared = 1.0 + 3.0 * sourceRadius * sourceRadius / (step * step);
  let whole = floor(sqrt(squared));
  let blend = (squared - whole * whole) / (2.0 * whole + 1.0);
  let halfStep = 0.5 * scale * step;
  return mix(boxedSincSquared(x, whole * halfStep), boxedSincSquared(x, (whole + 1.0) * halfStep), blend);
}

/** `sinc^2` stays under `1 / d^2`, `d` being the distance from the widest box to the axis. */
fn streakBound(peak: f32, x: f32, widest: f32, y: f32) -> f32 {
  let clear = max(abs(x) - widest, 1.0);
  return peak / (clear * clear * max(y * y, 1.0));
}

/** The pattern value under which each scratch's term stays below its part of the display cutoff. */
fn negligibleStreak(irradiance: vec3f, share: vec3f) -> vec3f {
  return vec3f(FLARE_CUTOFF / f32(SCRATCH_COUNT)) / max(irradiance * share, vec3f(1e-20));
}

fn streakPsf(theta: vec2f, wavelength: f32, pupil: f32, pixelAngle: f32, sourceRadius: f32, negligible: f32) -> f32 {
  var area = 0.0;
  for (var i = 0u; i < SCRATCH_COUNT; i++) {
    area += SCRATCHES[i].y * pupil * SCRATCHES[i].z;
  }
  var sum = 0.0;
  for (var i = 0u; i < SCRATCH_COUNT; i++) {
    let scratch = SCRATCHES[i];
    let angle = scratch.x * PI / 180.0;
    let direction = vec2f(cos(angle), sin(angle));
    let extent = scratch.y * pupil;
    let along = dot(theta, direction);
    let across = theta.y * direction.x - theta.x * direction.y;
    let scale = PI * extent / wavelength;
    let step = pixelAngle * max(abs(direction.x), abs(direction.y));
    let y = PI * scratch.z * across / wavelength;
    let peak = extent * scratch.z / area * (extent / wavelength) * (scratch.z / wavelength);
    let widest = 0.5 * scale * (2.0 * step + sqrt(3.0) * sourceRadius);
    if (streakBound(peak, scale * along, widest, y) < negligible) {
      continue;
    }
    let fall = select(sin(y) / y, 1.0, y == 0.0);
    sum += peak * acrossStreak(scale * along, scale, step, sourceRadius) * fall * fall;
  }
  return sum;
}

fn coreWeight(delta: vec2f) -> f32 {
  let weight = max(vec2f(1.0) - abs(delta) / f32(CORE_HALF_WIDTH), vec2f(0.0));
  return weight.x * weight.y;
}

fn coreTerm(index: u32, blades: u32, source: vec2f, pupil: f32, pixelAngle: f32, sourceRadius: f32) -> vec3f {
  let side = u32(2 * CORE_HALF_WIDTH);
  let first = floor(source - vec2f(0.5)) - vec2f(f32(CORE_HALF_WIDTH - 1)) + vec2f(0.5);
  let delta = first + vec2f(f32(index % side), f32(index / side)) - source;
  let theta = delta * pixelAngle;
  return coreWeight(delta) * pixelAngle * pixelAngle * vec3f(
    aperturePsf(blades, theta, WAVELENGTH_RED, pupil, pixelAngle, sourceRadius),
    aperturePsf(blades, theta, WAVELENGTH_GREEN, pupil, pixelAngle, sourceRadius),
    aperturePsf(blades, theta, WAVELENGTH_BLUE, pupil, pixelAngle, sourceRadius),
  );
}

fn scratchedPsf(clean: vec3f, core: vec3f, blades: u32, delta: vec2f, irradiance: vec3f, pupil: f32, pixelAngle: f32, sourceRadius: f32) -> vec3f {
  let share = vec3f(
    scatteredShare(blades, WAVELENGTH_RED, pupil),
    scatteredShare(blades, WAVELENGTH_GREEN, pupil),
    scatteredShare(blades, WAVELENGTH_BLUE, pupil),
  );
  var kept = clean;
  let weight = coreWeight(delta);
  if (weight > 0.0) {
    kept = clean * (vec3f(1.0) - weight * min(share / core, vec3f(1.0)));
  }
  let theta = delta * pixelAngle;
  let negligible = negligibleStreak(irradiance, share);
  return kept + share * vec3f(
    streakPsf(theta, WAVELENGTH_RED, pupil, pixelAngle, sourceRadius, negligible.r),
    streakPsf(theta, WAVELENGTH_GREEN, pupil, pixelAngle, sourceRadius, negligible.g),
    streakPsf(theta, WAVELENGTH_BLUE, pupil, pixelAngle, sourceRadius, negligible.b),
  );
}
