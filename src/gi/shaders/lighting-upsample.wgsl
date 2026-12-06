// Edge-aware upsample of the filtered, demodulated illumination to the render grid.
// Pixels the lighting grid cannot stand in for take one path sample of their own.

@group(1) @binding(0) var texFiltered: texture_2d<f32>;
@group(1) @binding(1) var texDepth: texture_2d<f32>;
@group(1) @binding(2) var texNormal: texture_2d<f32>;
@group(1) @binding(3) var outIllumination: texture_storage_2d<rgba16float, write>;

const PLANE_TOLERANCE: f32 = 0.02;
const NORMAL_TOLERANCE: f32 = 0.9;

/** Illumination and 1 when lighting pixel `tap` lies on the same surface, else zero. */
fn matchingTap(tap: vec2i, x: vec3f, n: vec3f, material: f32) -> vec4f {
  if (any(tap < vec2i(0)) || any(tap >= vec2i(lightingResolution()))) {
    return vec4f(0.0);
  }
  let source = representativePixel(vec2u(tap));
  let depth = textureLoad(texDepth, source, 0).x;
  let normal = textureLoad(texNormal, source, 0);
  if (!surfaceHit(depth) || abs(normal.w - material) > 0.5 || dot(normal.xyz, n) < NORMAL_TOLERANCE
    || abs(dot(renderSurfacePosition(uni.cam, source, depth) - x, n)) > PLANE_TOLERANCE) {
    return vec4f(0.0);
  }
  return vec4f(textureLoad(texFiltered, tap, 0).xyz, 1.0);
}

fn upsampled(pixel: vec2u, x: vec3f, n: vec3f, material: f32) -> vec4f {
  let divisor = lightingDivisor();
  let base = vec2i(pixel / vec2u(divisor));
  let fraction = vec2f(pixel % vec2u(divisor)) / f32(divisor);
  var sum = vec4f(0.0);
  for (var dy = 0; dy < 2; dy++) {
    for (var dx = 0; dx < 2; dx++) {
      let weight = select(1.0 - fraction.x, fraction.x, dx == 1)
        * select(1.0 - fraction.y, fraction.y, dy == 1);
      if (weight > 0.0) {
        sum += matchingTap(base + vec2i(dx, dy), x, n, material) * weight;
      }
    }
  }
  if (sum.w > 0.0) {
    return vec4f(sum.xyz / sum.w, 1.0);
  }
  for (var dy = -1; dy <= 2; dy++) {
    for (var dx = -1; dx <= 2; dx++) {
      let offset = vec2f(f32(dx), f32(dy)) - fraction;
      sum += matchingTap(base + vec2i(dx, dy), x, n, material) / (1.0 + dot(offset, offset));
    }
  }
  if (sum.w > 0.0) {
    return vec4f(sum.xyz / sum.w, 1.0);
  }
  return vec4f(0.0);
}

/** ReSTIR's neighbours carry only the enabled terms; glass and Denoised PT ignore the toggles. */
fn fallbackRadiance(pixel: vec2u, x: vec3f, packedNormal: vec4f) -> vec3f {
  let materialIndex = u32(abs(packedNormal.w) + 0.5);
  let albedo = materialAlbedo(materialIndex);
  rngInit(pixel, uni.frame, 13u);
  let radiance = pathRadiance(
    x,
    packedNormal.xyz,
    albedo,
    materialIndex,
    packedNormal.w > 0.0,
    normalize(x - uni.cam.pos.xyz),
    uni.maxBounces + 1u,
  );
  let toggles = uni.flags & (FLAG_DI_ENABLED | FLAG_GI_ENABLED);
  if (materialIndex > 0u || (uni.flags & FLAG_PATH_TRACED) != 0u
    || toggles == (FLAG_DI_ENABLED | FLAG_GI_ENABLED)) {
    return radiance;
  }
  // Replaying the seed reproduces the path's first light sample.
  rngInit(pixel, uni.frame, 13u);
  let direct = nextEventEstimation(x, packedNormal.xyz, albedo) + sunDiffuse(x, packedNormal.xyz, albedo);
  let indirect = max(radiance - direct, vec3f(0.0));
  return select(vec3f(0.0), direct, (toggles & FLAG_DI_ENABLED) != 0u)
    + select(vec3f(0.0), indirect, (toggles & FLAG_GI_ENABLED) != 0u);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= uni.resolution)) {
    return;
  }
  let depth = textureLoad(texDepth, pixel, 0).x;
  if (!surfaceHit(depth)) {
    textureStore(outIllumination, pixel, vec4f(0.0));
    return;
  }
  let x = renderSurfacePosition(uni.cam, pixel, depth);
  let packedNormal = textureLoad(texNormal, pixel, 0);
  let result = upsampled(pixel, x, packedNormal.xyz, packedNormal.w);
  if (result.w > 0.0) {
    textureStore(outIllumination, pixel, result);
    return;
  }

  let radiance = min(fallbackRadiance(pixel, x, packedNormal), vec3f(MAX_ILLUMINATION));
  textureStore(outIllumination, pixel, vec4f(radiance, 1.0));
}
