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
@group(2) @binding(2) var<storage, read> flareState: array<vec4f, 1>;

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
// Distances are in render heights, centred on the sun; colours are exposed linear light.

const GHOST_GAIN: f32 = 0.3;
const STAR_GAIN: f32 = 2.0;
const STAR_CORE: f32 = 0.01;
const STAR_LENGTH: f32 = 0.22;
const STAR_SHARPNESS: f32 = 24.0;

fn ghost(offset: vec2f, along: vec2f, size: f32, tint: vec3f) -> vec3f {
  let d = length(offset - along);
  return tint * exp(-(d * d) / (size * size));
}

fn flareLight(pixel: vec2f) -> vec3f {
  let state = flareState[0];
  if (state.z <= 0.0) {
    return vec3f(0.0);
  }
  let resolution = vec2f(uni.resolution);
  let scale = vec2f(resolution.x / resolution.y, 1.0);
  let offset = (pixel / resolution - state.xy) * scale;
  let toCentre = (vec2f(0.5) - state.xy) * scale;
  var ghosts = ghost(offset, toCentre * 0.45, 0.05, vec3f(1.0, 0.8, 0.6));
  ghosts += ghost(offset, toCentre * 0.9, 0.09, vec3f(0.6, 0.8, 1.0));
  ghosts += ghost(offset, toCentre * 1.5, 0.04, vec3f(0.7, 1.0, 0.7));
  ghosts += ghost(offset, toCentre * 2.1, 0.12, vec3f(1.0, 0.7, 0.9));
  let r = length(offset);
  let spokes = pow(abs(cos(3.0 * atan2(offset.y, offset.x))), STAR_SHARPNESS);
  let star = vec3f(1.0, 0.95, 0.85) * (spokes * exp(-r / STAR_LENGTH) / (1.0 + r / STAR_CORE));
  return state.z * (GHOST_GAIN * ghosts + STAR_GAIN * star);
}

fn glareLight(pixel: vec2f) -> vec3f {
  return GLARE_NEAR_GAIN * bilinear(glareNear, pixel, 4u) + GLARE_WIDE_GAIN * bilinear(glareWide, pixel, 16u);
}

fn displayWithEffects(radiance: vec3f, pixel: vec2f) -> vec4f {
  return displayExposed(radiance * uni.exposure, pixel);
}

/** `exposed` is radiance x exposure; glare and flare are added here, after any transition blend, so they never fade with it. */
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
  var exposed = select(illumination * albedo + emission, illumination, (uni.flags & FLAG_BDPT) != 0u) * uni.exposure;
  if (uni.transition.z > 0.0) {
    exposed = mix(exposed, transitionExposed(coord.xy), uni.transition.z);
  }
  return displayExposed(exposed, coord.xy);
}

@fragment
fn fsReference(@builtin(position) coord: vec4f) -> @location(0) vec4f {
  return displayWithEffects(textureLoad(texColor, vec2u(coord.xy), 0).xyz, coord.xy);
}
