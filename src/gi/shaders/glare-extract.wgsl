// Glare bright pass: the exposed colour above `GLARE_THRESHOLD`, averaged over
// 4x4 pixels into the near-halo texture. Reads the linear image only; the capture
// and the reference accumulation never see this pass.

@group(1) @binding(0) var texColor: texture_2d<f32>;
@group(1) @binding(1) var texAlbedo: texture_2d<f32>;
@group(1) @binding(2) var texEmission: texture_2d<f32>;
@group(1) @binding(3) var outNear: texture_storage_2d<rgba16float, write>;

const GLARE_STRIDE: u32 = 4u;

fn exposedRadiance(pixel: vec2u) -> vec3f {
  let color = textureLoad(texColor, pixel, 0).xyz;
  if ((uni.flags & (FLAG_REFERENCE | FLAG_BDPT)) != 0u) {
    return color * uni.exposure;
  }
  return (color * textureLoad(texAlbedo, pixel, 0).xyz + textureLoad(texEmission, pixel, 0).xyz) * uni.exposure;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let size = textureDimensions(outNear);
  if (gid.x >= size.x || gid.y >= size.y) {
    return;
  }
  var sum = vec3f(0.0);
  for (var j = 0u; j < GLARE_STRIDE; j++) {
    for (var i = 0u; i < GLARE_STRIDE; i++) {
      let pixel = min(gid.xy * GLARE_STRIDE + vec2u(i, j), uni.resolution - vec2u(1u));
      sum += brightExcess(exposedRadiance(pixel));
    }
  }
  let mean = sum / f32(GLARE_STRIDE * GLARE_STRIDE);
  textureStore(outNear, gid.xy, vec4f(min(mean, vec3f(GLARE_TEXEL_MAX)), 1.0));
}
