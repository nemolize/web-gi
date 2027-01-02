// Fullscreen resolve: remodulate albedo, tone map, encode to sRGB.
// The canvas backing store matches the render resolution, so the fragment's
// framebuffer coordinate indexes the source textures directly.

@group(0) @binding(0) var<uniform> uni: Uniforms;
// Written by the meter earlier in the same frame; see `meter.wgsl`.
@group(0) @binding(1) var<storage, read> exposureState: array<f32>;
@group(1) @binding(0) var texColor: texture_2d<f32>;
@group(1) @binding(1) var texAlbedo: texture_2d<f32>;
@group(1) @binding(2) var texEmission: texture_2d<f32>;
@group(1) @binding(3) var texSnapshot: texture_2d<f32>;
// The glare halo and the flare state; see `glare.ts`.
@group(2) @binding(0) var glareHalo: texture_2d<f32>;
@group(2) @binding(1) var<storage, read> flareState: array<vec4f, 3>;

@vertex
fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[index], 0.0, 1.0);
}

/** `pixel` is the render pixel, `scale` the render pixels per texel; the halo covers only the current render size, not the allocation. */
fn bilinear(tex: texture_2d<f32>, pixel: vec2f, scale: u32) -> vec4f {
  let texel = pixel / f32(scale) - vec2f(0.5);
  let base = vec2i(floor(texel));
  let fraction = fract(texel);
  let limit = vec2i((uni.resolution + vec2u(scale - 1u)) / vec2u(scale)) - vec2i(1);
  let a = textureLoad(tex, clamp(base, vec2i(0), limit), 0);
  let b = textureLoad(tex, clamp(base + vec2i(1, 0), vec2i(0), limit), 0);
  let c = textureLoad(tex, clamp(base + vec2i(0, 1), vec2i(0), limit), 0);
  let d = textureLoad(tex, clamp(base + vec2i(1, 1), vec2i(0), limit), 0);
  return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
}

// ------------------------------------------------------------ lens flare
// Aperture optics are in `lens-flare.wgsl`; ghosts keep their earlier layout and tints.

/** Reflectance of one multi-coated air-glass surface, typically 0.2 to 0.5 percent. */
const GHOST_SURFACE_REFLECTANCE: f32 = 0.005;
/** Air-glass surfaces of a typical camera lens; an assumption, not a measured prescription (issue 695). */
const GHOST_LENS_SURFACES: f32 = 12.0;
const GHOST_PAIRS: f32 = GHOST_LENS_SURFACES * (GHOST_LENS_SURFACES - 1.0) / 2.0;
/** The four drawn ghosts share the energy of every two-reflection path (`GHOST_PAIRS` of them, each `R^2` of the source's), as a fraction of its irradiance. */
const GHOST_ENERGY: f32 = GHOST_PAIRS * GHOST_SURFACE_REFLECTANCE * GHOST_SURFACE_REFLECTANCE / 4.0;

/** A ghost at `k` times the way to the frame centre images the sun's disc scaled by `|1 - k|`; its edge is that blurred. */
fn ghost(blades: u32, sourceHeight: f32, pixelHeight: f32, offset: vec2f, k: f32, toCentre: vec2f, size: f32, tint: vec3f) -> vec3f {
  let edge = edgeSoftness(0.5 * pixelHeight, abs(1.0 - k) * sourceHeight);
  let coverage = clamp(0.5 - ghostDistance(blades, offset - toCentre * k, size) / (2.0 * edge), 0.0, 1.0);
  let solidAngle = PI * size * size * 4.0 * camTanHalfFov(uni.cam) * camTanHalfFov(uni.cam);
  return tint * coverage * GHOST_ENERGY / solidAngle;
}

fn flareLight(pixel: vec2f) -> vec3f {
  let state = flareState[0];
  if (state.z <= 0.0) {
    return vec3f(0.0);
  }
  let blades = lensFlareBlades();
  let resolution = vec2f(uni.resolution);
  let scale = vec2f(resolution.x / resolution.y, 1.0);
  let offset = (pixel / resolution - state.xy) * scale;
  let pixelHeight = 1.0 / resolution.y;
  let toCentre = (vec2f(0.5) - state.xy) * scale;
  let tanHalfFov = camTanHalfFov(uni.cam);
  let sourceRadius = flareState[1].w;
  let sourceHeight = sourceRadius / (2.0 * tanHalfFov);
  var ghosts = ghost(blades, sourceHeight, pixelHeight, offset, 0.45, toCentre, 0.05, vec3f(1.0, 0.8, 0.6));
  ghosts += ghost(blades, sourceHeight, pixelHeight, offset, 0.9, toCentre, 0.09, vec3f(0.6, 0.8, 1.0));
  ghosts += ghost(blades, sourceHeight, pixelHeight, offset, 1.5, toCentre, 0.04, vec3f(0.7, 1.0, 0.7));
  ghosts += ghost(blades, sourceHeight, pixelHeight, offset, 2.1, toCentre, 0.12, vec3f(1.0, 0.7, 0.9));
  let pupil = SENSOR_HEIGHT / (4.0 * APERTURE_F_NUMBER * tanHalfFov);
  let theta = offset * 2.0 * tanHalfFov;
  let pixelAngle = 2.0 * tanHalfFov / resolution.y;
  let irradiance = flareState[1].xyz;
  var psf = vec3f(0.0);
  if (maxComponent(irradiance) * aperturePsfBound(blades, theta, pupil) >= FLARE_CUTOFF) {
    psf = vec3f(
      aperturePsf(blades, theta, WAVELENGTH_RED, pupil, pixelAngle, sourceRadius),
      aperturePsf(blades, theta, WAVELENGTH_GREEN, pupil, pixelAngle, sourceRadius),
      aperturePsf(blades, theta, WAVELENGTH_BLUE, pupil, pixelAngle, sourceRadius),
    );
  }
  if ((uni.flags & FLAG_LENS_FLARE_IMPERFECTIONS) != 0u) {
    psf = scratchedPsf(psf, flareState[2].xyz, blades, pixel - state.xy * resolution, irradiance, pupil, pixelAngle, sourceRadius);
  }
  return state.z * (irradiance * ghosts + irradiance * psf);
}

fn displayExposed(exposedIn: vec3f, pixel: vec2f) -> vec4f {
  var exposed = exposedIn;
  if ((uni.flags & FLAG_GLARE) != 0u) {
    // The pixel keeps what it does not scatter into the frame.
    let halo = bilinear(glareHalo, pixel, 2u);
    exposed = exposed * (1.0 - halo.a) + halo.rgb;
  }
  if ((uni.flags & FLAG_LENS_FLARE) != 0u) {
    exposed += flareLight(pixel);
  }
  return vec4f(linearToSrgb(toneCurve(exposed)), 1.0);
}

/** The previous frame's linear radiance, resampled to the current size. */
fn transitionRadiance(pixel: vec2f) -> vec3f {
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
    return mix(color, displayExposed(transitionRadiance(coord.xy) * uni.exposure, coord.xy), uni.transition.z);
  }
  return color;
}

@fragment
fn fsReference(@builtin(position) coord: vec4f) -> @location(0) vec4f {
  return displayExposed(textureLoad(texColor, vec2u(coord.xy), 0).xyz * uni.exposure, coord.xy);
}
