// Glare blurs. `GLARE_MODE` (0 halve, 1 horizontal blur, 2 vertical blur, 3 combine),
// `GLARE_WEIGHTS` and `GLARE_STRENGTH` are prepended; see `glare.ts`. `rgb` is the light that
// scatters and `a` the share of its texel that came from inside the frame.

@group(1) @binding(0) var src: texture_2d<f32>;
// Read by the combine pass alone, one per remaining Gaussian.
@group(1) @binding(1) var srcSecond: texture_2d<f32>;
@group(1) @binding(2) var srcThird: texture_2d<f32>;
@group(1) @binding(3) var srcFourth: texture_2d<f32>;
@group(1) @binding(4) var srcFifth: texture_2d<f32>;
@group(1) @binding(5) var dst: texture_storage_2d<rgba16float, write>;

struct GlarePass {
  /** The level written. */
  level: u32,
  /** The level the narrowest blurs run at. */
  blurLevel: u32,
  /** In texels of `level`. */
  sigma: f32,
}
@group(1) @binding(6) var<uniform> glare: GlarePass;

fn levelExtent(level: u32) -> vec2i {
  let pixels = 1u << level;
  return vec2i((uni.resolution + vec2u(pixels - 1u)) / vec2u(pixels));
}

fn blurred(texel: vec2i, axis: vec2i) -> vec4f {
  let limit = levelExtent(glare.level) - vec2i(1);
  // Night gains show a Gaussian's tail far out, so it is cut late.
  let radius = i32(ceil(4.0 * glare.sigma));
  var sum = vec4f(0.0);
  var weightSum = 0.0;
  for (var d = -radius; d <= radius; d++) {
    let weight = exp(-0.5 * f32(d * d) / (glare.sigma * glare.sigma));
    // Nothing is known past the frame: repeating the edge there would brighten a lamp cut by it.
    let at = texel + axis * d;
    if (all(at >= vec2i(0)) && all(at <= limit)) {
      sum += weight * textureLoad(src, at, 0);
    }
    weightSum += weight;
  }
  return sum / weightSum;
}

/** Reads a texture of `level` at the place of a half-size texel. */
fn fromLevel(tex: texture_2d<f32>, texel: vec2i, level: u32) -> vec4f {
  let limit = levelExtent(level) - vec2i(1);
  let at = (vec2f(texel) + vec2f(0.5)) * 2.0 / f32(1u << level) - vec2f(0.5);
  let base = vec2i(floor(at));
  let fraction = fract(at);
  let a = textureLoad(tex, clamp(base, vec2i(0), limit), 0);
  let b = textureLoad(tex, clamp(base + vec2i(1, 0), vec2i(0), limit), 0);
  let c = textureLoad(tex, clamp(base + vec2i(0, 1), vec2i(0), limit), 0);
  let d = textureLoad(tex, clamp(base + vec2i(1, 1), vec2i(0), limit), 0);
  return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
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
    let fine = glare.blurLevel;
    result = GLARE_WEIGHTS[0] * fromLevel(src, texel, fine) + GLARE_WEIGHTS[1] * fromLevel(srcSecond, texel, fine)
      + GLARE_WEIGHTS[2] * fromLevel(srcThird, texel, fine + 1u) + GLARE_WEIGHTS[3] * fromLevel(srcFourth, texel, fine + 1u)
      + GLARE_WEIGHTS[4] * fromLevel(srcFifth, texel, fine + 1u);
    // The source already holds the scattered share alone.
    result = vec4f(result.rgb / GLARE_STRENGTH, result.a);
  }
  textureStore(dst, gid.xy, result);
}
