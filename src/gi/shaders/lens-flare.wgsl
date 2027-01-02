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

fn apertureArea(blades: u32, pupil: f32) -> f32 {
  if (blades == 0u) {
    return PI * pupil * pupil;
  }
  return 0.5 * f32(blades) * pupil * pupil * sin(2.0 * PI / f32(blades));
}

/** Pixel-averaged PSF per steradian of a source disc of `sourceRadius`, as seen across a spike: vertices add incoherently, a circle takes the Airy envelope. */
fn aperturePsf(blades: u32, theta: vec2f, wavelength: f32, pupil: f32, pixelAngle: f32, sourceRadius: f32) -> f32 {
  let rho2 = dot(theta, theta);
  if (blades == 0u) {
    let peak = apertureArea(blades, pupil) / (wavelength * wavelength);
    let x = max(2.0 * PI * pupil * sqrt(rho2) / wavelength, 1e-3);
    return peak * min(1.0, 4.0 / (PI * x * x * x));
  }
  let halfAngle = PI / f32(blades);
  let area = apertureArea(blades, pupil);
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
