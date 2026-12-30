// One path sample for each pixel the upsample listed, packed into full workgroups.

@group(1) @binding(0) var texDepth: texture_2d<f32>;
@group(1) @binding(1) var texNormal: texture_2d<f32>;
@group(1) @binding(2) var outIllumination: texture_storage_2d<rgba32float, write>;

struct FallbackList {
  groups: array<u32, 3>,
  count: u32,
  pixels: array<u32>,
}
@group(1) @binding(3) var<storage, read> fallbackList: FallbackList;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= fallbackList.count) {
    return;
  }
  let listed = fallbackList.pixels[gid.x];
  let pixel = vec2u(listed & 0xffffu, listed >> 16u);
  let depth = textureLoad(texDepth, pixel, 0).x;
  let x = renderSurfacePosition(uni.cam, pixel, depth);
  let radiance = fallbackRadiance(pixel, x, textureLoad(texNormal, pixel, 0));
  textureStore(outIllumination, pixel, vec4f(min(radiance, vec3f(MAX_ILLUMINATION)), 1.0));
}
