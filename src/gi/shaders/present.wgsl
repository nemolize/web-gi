// Fullscreen resolve: remodulate albedo, tone map, encode to sRGB.
// The canvas backing store matches the render resolution, so the fragment's
// framebuffer coordinate indexes the source textures directly.

@group(0) @binding(0) var<uniform> uni: Uniforms;
@group(1) @binding(0) var texColor: texture_2d<f32>;
@group(1) @binding(1) var texAlbedo: texture_2d<f32>;
@group(1) @binding(2) var texEmission: texture_2d<f32>;
@group(1) @binding(3) var texSnapshot: texture_2d<f32>;
// Glare halos and the flare state; see `glare.ts`.
@group(2) @binding(0) var glareNear: texture_2d<f32>;
@group(2) @binding(1) var glareWide: texture_2d<f32>;
@group(2) @binding(2) var<storage, read> flareState: array<vec4f, 2>;

@vertex
fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[index], 0.0, 1.0);
}

/** `pixel` is the render pixel, `scale` the render pixels per texel; the halo covers only the current render size, not the allocation. */
fn bilinear(tex: texture_2d<f32>, pixel: vec2f, scale: u32) -> vec3f {
  let texel = pixel / f32(scale) - vec2f(0.5);
  let base = vec2i(floor(texel));
  let fraction = fract(texel);
  let limit = vec2i((uni.resolution + vec2u(scale - 1u)) / vec2u(scale)) - vec2i(1);
  let a = textureLoad(tex, clamp(base, vec2i(0), limit), 0).xyz;
  let b = textureLoad(tex, clamp(base + vec2i(1, 0), vec2i(0), limit), 0).xyz;
  let c = textureLoad(tex, clamp(base + vec2i(0, 1), vec2i(0), limit), 0).xyz;
  let d = textureLoad(tex, clamp(base + vec2i(1, 1), vec2i(0), limit), 0).xyz;
  return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
}

// ------------------------------------------------------------ lens flare
// The sun's irradiance spread by the lens's point-spread function: the squared Fourier transform
// of the aperture (Fraunhofer diffraction), averaged over each pixel. `lens-flare.ts` mirrors it.
// The camera is a pinhole, so the lens is assumed: a full-frame sensor behind an f/8 stop.
// Ghosts keep their layout and gain, and take the aperture's outline.

const SENSOR_HEIGHT: f32 = 0.024;
const APERTURE_F_NUMBER: f32 = 8.0;
const WAVELENGTH_RED: f32 = 6.11e-7;
const WAVELENGTH_GREEN: f32 = 5.49e-7;
const WAVELENGTH_BLUE: f32 = 4.64e-7;
const FLARE_CUTOFF: f32 = 0.5 / (255.0 * 12.92);
const GHOST_GAIN: f32 = 0.3;

fn sineIntegralF(z: f32) -> f32 {
  if (z > 20.0) {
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
  if (z > 20.0) {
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
    return PI / 2.0 - si + s * s / x;
  }
  return sineIntegralF(z) * cos(z) + sineIntegralG(z) * sin(z) + s * s / x;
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

/** Edge `edge` of a regular polygon faces `edgeNormal`; edge 0 faces +x, so the first spike points along +x. */
fn edgeNormal(blades: u32, edge: u32) -> vec2f {
  let angle = 2.0 * PI * f32(edge) / f32(blades);
  return vec2f(cos(angle), sin(angle));
}

/**
 * The PSF per steradian at the angular offset `theta` from the sun, for one wavelength, averaged over
 * a pixel `pixelAngle` wide: a regular polygon sums its vertices' diffraction incoherently (the fringes
 * between them are finer than a pixel) with each spike's width kept through `boxedSincSquared`; a
 * circle takes the Airy pattern's envelope. Both are capped at the on-axis peak.
 */
fn aperturePsf(blades: u32, theta: vec2f, wavelength: f32, pupil: f32, pixelAngle: f32) -> f32 {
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
  let softening = wavelength / (PI * edgeLength);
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
    let h = PI * edgeLength * 0.5 * pixelAngle * max(abs(t.x), abs(t.y)) / wavelength;
    sum += along * along * boxedSincSquared(x, h) / (rho2 * rho2);
    let own = along * across / (rho2 * (across * across + softening * softening));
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

/** Signed distance (render heights) to a ghost's outline: a regular polygon, or a disc for 0 blades, of the same area as a Gaussian of `size`. */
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

/** An upper bound on `aperturePsf` for any wavelength: lets `flareLight` skip pixels where the spikes fall below `FLARE_CUTOFF`. */
fn spikeBound(blades: u32, theta: vec2f, pupil: f32) -> f32 {
  let rho2 = max(dot(theta, theta), 1e-12);
  if (blades == 0u) {
    return WAVELENGTH_RED / (2.0 * PI * PI * PI * pupil * sqrt(rho2) * rho2);
  }
  return tan(PI / f32(blades)) / (PI * PI * rho2);
}

fn ghost(blades: u32, offset: vec2f, along: vec2f, size: f32, tint: vec3f) -> vec3f {
  let pixelHeight = 1.0 / f32(uni.resolution.y);
  let coverage = clamp(0.5 - ghostDistance(blades, offset - along, size) / pixelHeight, 0.0, 1.0);
  return tint * coverage;
}

fn flareLight(pixel: vec2f) -> vec3f {
  let state = flareState[0];
  if (state.z <= 0.0) {
    return vec3f(0.0);
  }
  let blades = (uni.flags >> LENS_FLARE_BLADES_SHIFT) & 15u;
  let resolution = vec2f(uni.resolution);
  let scale = vec2f(resolution.x / resolution.y, 1.0);
  let offset = (pixel / resolution - state.xy) * scale;
  let toCentre = (vec2f(0.5) - state.xy) * scale;
  var ghosts = ghost(blades, offset, toCentre * 0.45, 0.05, vec3f(1.0, 0.8, 0.6));
  ghosts += ghost(blades, offset, toCentre * 0.9, 0.09, vec3f(0.6, 0.8, 1.0));
  ghosts += ghost(blades, offset, toCentre * 1.5, 0.04, vec3f(0.7, 1.0, 0.7));
  ghosts += ghost(blades, offset, toCentre * 2.1, 0.12, vec3f(1.0, 0.7, 0.9));
  let tanHalfFov = camTanHalfFov(uni.cam);
  let pupil = SENSOR_HEIGHT / (4.0 * APERTURE_F_NUMBER * tanHalfFov);
  let theta = offset * 2.0 * tanHalfFov;
  let pixelAngle = 2.0 * tanHalfFov / resolution.y;
  let irradiance = flareState[1].xyz;
  var spikes = vec3f(0.0);
  if (maxComponent(irradiance) * spikeBound(blades, theta, pupil) >= FLARE_CUTOFF) {
    spikes = irradiance * vec3f(
      aperturePsf(blades, theta, WAVELENGTH_RED, pupil, pixelAngle),
      aperturePsf(blades, theta, WAVELENGTH_GREEN, pupil, pixelAngle),
      aperturePsf(blades, theta, WAVELENGTH_BLUE, pupil, pixelAngle),
    );
  }
  return state.z * (GHOST_GAIN * ghosts + spikes);
}

fn glareLight(pixel: vec2f) -> vec3f {
  return GLARE_NEAR_GAIN * bilinear(glareNear, pixel, 4u) + GLARE_WIDE_GAIN * bilinear(glareWide, pixel, 16u);
}

fn displayExposed(exposedIn: vec3f, pixel: vec2f) -> vec4f {
  var exposed = exposedIn;
  if ((uni.flags & FLAG_GLARE) != 0u) {
    exposed = exposed * (1.0 - GLARE_NEAR_GAIN - GLARE_WIDE_GAIN) + glareLight(pixel);
  }
  if ((uni.flags & FLAG_LENS_FLARE) != 0u) {
    exposed += flareLight(pixel);
  }
  return vec4f(linearToSrgb(toneCurve(exposed)), 1.0);
}

/** The previous frame's exposed linear radiance, resampled to the current size. */
fn transitionExposed(pixel: vec2f) -> vec3f {
  let texel = pixel / vec2f(uni.resolution) * uni.transition.xy - vec2f(0.5);
  let base = vec2i(floor(texel));
  let fraction = fract(texel);
  let limit = vec2i(uni.transition.xy) - vec2i(1);
  let a = textureLoad(texSnapshot, clamp(base, vec2i(0), limit), 0);
  let b = textureLoad(texSnapshot, clamp(base + vec2i(1, 0), vec2i(0), limit), 0);
  let c = textureLoad(texSnapshot, clamp(base + vec2i(0, 1), vec2i(0), limit), 0);
  let d = textureLoad(texSnapshot, clamp(base + vec2i(1, 1), vec2i(0), limit), 0);
  return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y).xyz;
}

@fragment
fn fsRestir(@builtin(position) coord: vec4f) -> @location(0) vec4f {
  let pixel = vec2u(coord.xy);
  let illumination = textureLoad(texColor, pixel, 0).xyz;
  let albedo = textureLoad(texAlbedo, pixel, 0).xyz;
  let emission = textureLoad(texEmission, pixel, 0).xyz;
  let exposed = select(illumination * albedo + emission, illumination, colorIsComposited()) * uni.exposure;
  let color = displayExposed(exposed, coord.xy);
  if (uni.transition.z > 0.0) {
    return mix(color, displayExposed(transitionExposed(coord.xy), coord.xy), uni.transition.z);
  }
  return color;
}

@fragment
fn fsReference(@builtin(position) coord: vec4f) -> @location(0) vec4f {
  return displayExposed(textureLoad(texColor, vec2u(coord.xy), 0).xyz * uni.exposure, coord.xy);
}
