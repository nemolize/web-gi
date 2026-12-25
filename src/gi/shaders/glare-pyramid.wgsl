// Glare pyramid. `GLARE_MODE` (0 halve, 1 horizontal blur, 2 vertical blur, 3 accumulate),
// `GLARE_COMPONENTS` and `GLARE_WEIGHTS` are prepended; see `glare.ts`. `rgb` is light and `a`
// the share of it that came from inside the frame.

@group(1) @binding(0) var src: texture_2d<f32>;
@group(1) @binding(1) var coarse: texture_2d<f32>;
@group(1) @binding(2) var dst: texture_storage_2d<rgba16float, write>;

struct GlareLevel {
  level: u32,
  base: u32,
  /** Every Gaussian's sigma in the texels of its own level. */
  sigma: f32,
}
@group(1) @binding(3) var<uniform> glare: GlareLevel;

fn levelExtent(level: u32) -> vec2i {
  let pixels = 1u << level;
  return vec2i((uni.resolution + vec2u(pixels - 1u)) / vec2u(pixels));
}

fn coarseSample(texel: vec2i) -> vec4f {
  let limit = levelExtent(glare.level + 1u) - vec2i(1);
  let at = (vec2f(texel) + vec2f(0.5)) / 2.0 - vec2f(0.5);
  let base = vec2i(floor(at));
  let fraction = fract(at);
  let a = textureLoad(coarse, clamp(base, vec2i(0), limit), 0);
  let b = textureLoad(coarse, clamp(base + vec2i(1, 0), vec2i(0), limit), 0);
  let c = textureLoad(coarse, clamp(base + vec2i(0, 1), vec2i(0), limit), 0);
  let d = textureLoad(coarse, clamp(base + vec2i(1, 1), vec2i(0), limit), 0);
  return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
}

fn blurred(texel: vec2i, axis: vec2i) -> vec4f {
  let limit = levelExtent(glare.level) - vec2i(1);
  // Halving and reading back bilinearly already spread a texel by about half a texel.
  let sigma = sqrt(max(glare.sigma * glare.sigma - 0.25, 0.01));
  let radius = i32(ceil(3.0 * sigma));
  var sum = vec4f(0.0);
  var weightSum = 0.0;
  for (var d = -radius; d <= radius; d++) {
    let weight = exp(-0.5 * f32(d * d) / (sigma * sigma));
    // Nothing is known past the frame: repeating the edge there would brighten a lamp cut by it.
    let at = texel + axis * d;
    if (all(at >= vec2i(0)) && all(at <= limit)) {
      sum += weight * textureLoad(src, at, 0);
    }
    weightSum += weight;
  }
  return sum / weightSum;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let texel = vec2i(gid.xy);
  if (any(texel >= levelExtent(glare.level))) {
    return;
  }
  var result = vec4f(0.0);
  if (GLARE_MODE == 0u) {
    let limit = levelExtent(glare.level - 1u) - vec2i(1);
    for (var j = 0; j < 2; j++) {
      for (var i = 0; i < 2; i++) {
        result += 0.25 * textureLoad(src, min(texel * 2 + vec2i(i, j), limit), 0);
      }
    }
  } else if (GLARE_MODE == 1u) {
    result = blurred(texel, vec2i(1, 0));
  } else if (GLARE_MODE == 2u) {
    result = blurred(texel, vec2i(0, 1));
  } else {
    if (glare.level >= glare.base) {
      result = GLARE_WEIGHTS[glare.level - glare.base] * textureLoad(src, texel, 0);
    }
    if (glare.level + 1u < glare.base + GLARE_COMPONENTS) {
      result += coarseSample(texel);
    }
  }
  textureStore(dst, gid.xy, result);
}
