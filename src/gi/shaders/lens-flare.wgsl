// The lens flare's aperture optics; `lens-flare.ts` mirrors it and ADR 0023 states the model.

const SENSOR_HEIGHT: f32 = 0.024;
const APERTURE_F_NUMBER: f32 = 8.0;
const WAVELENGTH_RED: f32 = 6.11e-7;
const WAVELENGTH_GREEN: f32 = 5.49e-7;
const WAVELENGTH_BLUE: f32 = 4.64e-7;
/** Past this the series is accurate to about 1e-5, and the rational form's `z^8` nears the f32 range. */
const SINE_INTEGRAL_SERIES_FROM: f32 = 20.0;
const FLARE_CUTOFF: f32 = 0.5 / (255.0 * 12.92);

fn sineIntegralF(z: f32) -> f32 {
  if (z > SINE_INTEGRAL_SERIES_FROM) {
    let w = 1.0 / (z * z);
    return (1.0 - 2.0 * w + 24.0 * w * w) / z;
  }
  let z2 = z * z;
  let z4 = z2 * z2;
  let z6 = z4 * z2;
  let z8 = z4 * z4;
  return (z8 + 38.027264 * z6 + 265.187033 * z4 + 335.67732 * z2 + 38.102495)
    / (z8 + 40.021433 * z6 + 322.624911 * z4 + 570.23628 * z2 + 157.105423) / z;
}

fn sineIntegralG(z: f32) -> f32 {
  if (z > SINE_INTEGRAL_SERIES_FROM) {
    let w = 1.0 / (z * z);
    return (1.0 - 6.0 * w + 120.0 * w * w) * w;
  }
  let z2 = z * z;
  let z4 = z2 * z2;
  let z6 = z4 * z2;
  let z8 = z4 * z4;
  return (z8 + 42.242855 * z6 + 302.757865 * z4 + 352.018498 * z2 + 21.821899)
    / (z8 + 48.196927 * z6 + 482.485984 * z4 + 1114.978885 * z2 + 449.690326) / (z * z);
}

/** The integral from `x` to infinity of `sinc(t)^2`, for `x > 0`, kept as a tail so differences stay exact. */
fn sincSquaredTail(x: f32) -> f32 {
  let z = 2.0 * x;
  let s = sin(x);
  if (z < 1.0) {
    let z2 = z * z;
    let si = z * (1.0 - z2 / 18.0 + z2 * z2 / 600.0 - z2 * z2 * z2 / 35280.0);
    return PI / 2.0 - si + select(s * s / x, 0.0, x == 0.0);
  }
  return sineIntegralF(z) * cos(z) + sineIntegralG(z) * sin(z) + select(s * s / x, 0.0, x == 0.0);
}

/** The mean of `sinc(t)^2` over `[x - h, x + h]`: the PSF's transverse profile seen through a pixel `2h` wide. */
fn boxedSincSquared(x: f32, h: f32) -> f32 {
  if (h < 0.1) {
    let s = select(sin(x) / x, 1.0, x == 0.0);
    return s * s;
  }
  let a = x - h;
  let b = x + h;
  var area: f32;
  if (a >= 0.0) {
    area = sincSquaredTail(a) - sincSquaredTail(b);
  } else if (b <= 0.0) {
    area = sincSquaredTail(-b) - sincSquaredTail(-a);
  } else {
    area = PI - sincSquaredTail(-a) - sincSquaredTail(b);
  }
  return area / (2.0 * h);
}

fn edgeNormal(blades: u32, edge: u32) -> vec2f {
  let angle = 2.0 * PI * f32(edge) / f32(blades);
  return vec2f(cos(angle), sin(angle));
}

/** Half-width of the box that blurs an edge as much as a pixel of half-width `pixelHalf` and a uniform source disc of radius `sourceRadius` together. */
fn edgeSoftness(pixelHalf: f32, sourceRadius: f32) -> f32 {
  return sqrt(pixelHalf * pixelHalf + 0.75 * sourceRadius * sourceRadius);
}

/** Pixel-averaged PSF per steradian of a source disc of `sourceRadius`, as seen across a spike: vertices add incoherently, a circle takes the Airy envelope. */
fn aperturePsf(blades: u32, theta: vec2f, wavelength: f32, pupil: f32, pixelAngle: f32, sourceRadius: f32) -> f32 {
  let rho2 = dot(theta, theta);
  if (blades == 0u) {
    let peak = PI * pupil * pupil / (wavelength * wavelength);
    let x = max(2.0 * PI * pupil * sqrt(rho2) / wavelength, 1e-3);
    return peak * min(1.0, 4.0 / (PI * x * x * x));
  }
  let halfAngle = PI / f32(blades);
  let area = 0.5 * f32(blades) * pupil * pupil * sin(2.0 * halfAngle);
  let peak = area / (wavelength * wavelength);
  if (rho2 <= 0.0) {
    return peak;
  }
  let edgeLength = 2.0 * pupil * sin(halfAngle);
  let crossTermSoftening = wavelength / (PI * edgeLength);
  var sum = 0.0;
  var crossSum = 0.0;
  var first = 0.0;
  var previous = 0.0;
  for (var edge = 0u; edge < blades; edge++) {
    let n = edgeNormal(blades, edge);
    let t = vec2f(-n.y, n.x);
    let along = dot(theta, n);
    let across = dot(theta, t);
    let x = PI * edgeLength * across / wavelength;
    let pixelHalf = 0.5 * pixelAngle * max(abs(t.x), abs(t.y));
    let h = PI * edgeLength * edgeSoftness(pixelHalf, sourceRadius) / wavelength;
    sum += along * along * boxedSincSquared(x, h) / (rho2 * rho2);
    let own = along * across / (rho2 * (across * across + crossTermSoftening * crossTermSoftening));
    if (edge == 0u) {
      first = own;
    } else {
      crossSum += own * previous;
    }
    previous = own;
  }
  crossSum += previous * first;
  let psf = edgeLength * edgeLength * sum / (4.0 * PI * PI * area)
    - 2.0 * crossSum * wavelength * wavelength / (16.0 * PI * PI * PI * PI * area);
  return min(max(psf, 0.0), peak);
}

/** Signed distance to a ghost's outline: a polygon or disc with the area of a Gaussian of `size`. */
fn ghostDistance(blades: u32, point: vec2f, size: f32) -> f32 {
  if (blades == 0u) {
    return length(point) - size;
  }
  let halfAngle = PI / f32(blades);
  let circumradius = size * sqrt(2.0 * PI / (f32(blades) * sin(2.0 * halfAngle)));
  var farthest = -1e30;
  for (var edge = 0u; edge < blades; edge++) {
    farthest = max(farthest, dot(point, edgeNormal(blades, edge)));
  }
  return farthest - circumradius * cos(halfAngle);
}

/** An upper bound on `aperturePsf` for any wavelength. */
fn aperturePsfBound(blades: u32, theta: vec2f, pupil: f32) -> f32 {
  let rho2 = max(dot(theta, theta), 1e-12);
  if (blades == 0u) {
    return WAVELENGTH_RED / (2.0 * PI * PI * PI * pupil * sqrt(rho2) * rho2);
  }
  return tan(PI / f32(blades)) / (PI * PI * rho2);
}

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
  var area = PI * pupil * pupil;
  if (blades != 0u) {
    area = 0.5 * f32(blades) * pupil * pupil * sin(2.0 * PI / f32(blades));
  }
  let fill = covered / area;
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

fn streakPsf(theta: vec2f, wavelength: f32, pupil: f32, pixelAngle: f32, sourceRadius: f32, negligible: f32) -> f32 {
  var area = 0.0;
  for (var i = 0u; i < SCRATCH_COUNT; i++) {
    area += SCRATCHES[i].y * pupil * SCRATCHES[i].z;
  }
  var sum = 0.0;
  for (var i = 0u; i < SCRATCH_COUNT; i++) {
    let scratch = SCRATCHES[i];
    let angle = scratch.x * PI / 180.0;
    let along = vec2f(cos(angle), sin(angle));
    let extent = scratch.y * pupil;
    // The scratch is long along `along`, so its pattern is narrow there and runs perpendicular to it.
    let narrow = dot(theta, along);
    let wide = theta.y * along.x - theta.x * along.y;
    let scale = PI * extent / wavelength;
    let step = pixelAngle * max(abs(along.x), abs(along.y));
    let y = PI * scratch.z * wide / wavelength;
    let peak = extent * scratch.z / area * (extent / wavelength) * (scratch.z / wavelength);
    // `sinc^2` stays under `1 / d^2`, `d` being the distance from the widest box to the axis.
    let widest = 0.5 * scale * (step + sqrt(3.0) * sourceRadius + step);
    let clear = max(abs(scale * narrow) - widest, 1.0);
    if (peak / (clear * clear * max(y * y, 1.0)) < negligible) {
      continue;
    }
    let fall = select(sin(y) / y, 1.0, y == 0.0);
    sum += peak * acrossStreak(scale * narrow, scale, step, sourceRadius) * fall * fall;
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
  // Each of the `SCRATCH_COUNT` skipped terms stays under its part of the cutoff.
  let negligible = vec3f(FLARE_CUTOFF / f32(SCRATCH_COUNT)) / max(irradiance * share, vec3f(1e-20));
  return kept + share * vec3f(
    streakPsf(theta, WAVELENGTH_RED, pupil, pixelAngle, sourceRadius, negligible.r),
    streakPsf(theta, WAVELENGTH_GREEN, pupil, pixelAngle, sourceRadius, negligible.g),
    streakPsf(theta, WAVELENGTH_BLUE, pupil, pixelAngle, sourceRadius, negligible.b),
  );
}
