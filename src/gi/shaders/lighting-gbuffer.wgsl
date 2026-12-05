// Copies each representative render pixel's surface into the lighting-resolution
// G-buffer, so the lighting passes read their own grid unchanged.

@group(1) @binding(0) var texDepth: texture_2d<f32>;
@group(1) @binding(1) var texNormal: texture_2d<f32>;
@group(1) @binding(2) var texAlbedo: texture_2d<f32>;
@group(1) @binding(3) var outDepth: texture_storage_2d<r32float, write>;
@group(1) @binding(4) var outNormal: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var outAlbedo: texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= lightingResolution())) {
    return;
  }
  let source = representativePixel(pixel);
  textureStore(outDepth, pixel, textureLoad(texDepth, source, 0));
  textureStore(outNormal, pixel, textureLoad(texNormal, source, 0));
  textureStore(outAlbedo, pixel, textureLoad(texAlbedo, source, 0));
}
