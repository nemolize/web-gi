// Primary visibility. Writes the G-buffer that every later pass reads.

@group(1) @binding(0) var outDepth: texture_storage_2d<r32float, write>;
@group(1) @binding(1) var outNormal: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var outAlbedo: texture_storage_2d<rgba8unorm, write>;
@group(1) @binding(3) var outEmission: texture_storage_2d<rgba32float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (pixel.x >= uni.resolution.x || pixel.y >= uni.resolution.y) {
    return;
  }
  // Unjittered on purpose: sub-pixel jitter flips edge pixels between two
  // surfaces every frame, so temporal reuse rejects their history and every
  // crease keeps a one-sample speckle line. It bought no anti-aliasing either,
  // since the present pass remodulates albedo from the current frame.
  let primaryDir = primaryRayDir(uni.cam, pixelNdc(pixel));
  let hit = traceScenePrimary(uni.cam.pos.xyz, primaryDir);

  if (!hit.hit) {
    textureStore(outDepth, pixel, vec4f(0.0));
    textureStore(outNormal, pixel, vec4f(0.0, 1.0, 0.0, 0.0));
    textureStore(outAlbedo, pixel, vec4f(0.0));
    // An escaped primary ray shows the sky through the emission target, which
    // the present pass adds on top of the zero albedo.
    textureStore(outEmission, pixel, vec4f(primarySkyPixel(vec2f(pixel) + vec2f(0.5)), 0.0));
    return;
  }

  textureStore(outDepth, pixel, vec4f(surfaceDepth(uni.cam, hit.pos), 0.0, 0.0, 0.0));
  let materialMarker = select(
    -f32(hit.materialIndex),
    f32(hit.materialIndex),
    hit.frontFace,
  );
  textureStore(outNormal, pixel, vec4f(hit.normal, materialMarker));
  textureStore(
    outAlbedo,
    pixel,
    vec4f(
      select(visibleSurfaceAlbedo(hit, primaryDir), vec3f(1.0), hit.materialIndex > 0u),
      select(0.0, 1.0, hit.materialIndex > 0u),
    ),
  );
  var visibleEmission = hit.emission;
  // BDPT evaluates its own reflection at the jittered primary hit.
  if ((uni.flags & FLAG_BDPT) == 0u) {
    visibleEmission += visibleWaterReflection(hit, primaryDir);
  }
  // Use the pixel-centre hit for history weights so jitter cannot bias shoreline coverage.
  let animatedWater = uni.waterPhase >= 0.0 && waterReflectionEnabled(hit);
  textureStore(outEmission, pixel, vec4f(visibleEmission, select(0.0, 1.0, animatedWater)));
}
