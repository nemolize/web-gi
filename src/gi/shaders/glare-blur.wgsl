// Glare blur. `GLARE_MODE` (0 horizontal, 1 vertical, 2 4x4 box down-sample),
// `GLARE_SIGMA` (fraction of the render height) and `GLARE_TEXEL_PIXELS` (render
// pixels per texel of this level) are prepended per pipeline.

@group(1) @binding(0) var src: texture_2d<f32>;
@group(1) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

const GLARE_MAX_RADIUS: i32 = 48;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixels = u32(GLARE_TEXEL_PIXELS);
  let extent = vec2i((uni.resolution + vec2u(pixels - 1u)) / vec2u(pixels));
  let texel = vec2i(gid.xy);
  if (texel.x >= extent.x || texel.y >= extent.y) {
    return;
  }
  let sourceExtent = select(extent, vec2i((uni.resolution + vec2u(3u)) / vec2u(4u)), GLARE_MODE == 2u);
  let limit = sourceExtent - vec2i(1);
  var sum = vec3f(0.0);
  if (GLARE_MODE == 2u) {
    for (var j = 0; j < 4; j++) {
      for (var i = 0; i < 4; i++) {
        sum += textureLoad(src, clamp(texel * 4 + vec2i(i, j), vec2i(0), limit), 0).xyz;
      }
    }
    textureStore(dst, gid.xy, vec4f(sum / 16.0, 1.0));
    return;
  }
  let sigma = max(GLARE_SIGMA * f32(uni.resolution.y) / GLARE_TEXEL_PIXELS, 0.75);
  let radius = min(i32(ceil(2.5 * sigma)), GLARE_MAX_RADIUS);
  let axis = select(vec2i(0, 1), vec2i(1, 0), GLARE_MODE == 0u);
  var weightSum = 0.0;
  for (var d = -radius; d <= radius; d++) {
    let weight = exp(-0.5 * f32(d * d) / (sigma * sigma));
    // Nothing is known past the frame: repeating the edge there would brighten a lamp cut by it.
    let at = texel + axis * d;
    if (all(at >= vec2i(0)) && all(at <= limit)) {
      sum += weight * textureLoad(src, at, 0).xyz;
    }
    weightSum += weight;
  }
  textureStore(dst, gid.xy, vec4f(sum / weightSum, 1.0));
}
