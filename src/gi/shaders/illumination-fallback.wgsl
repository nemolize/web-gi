// One path sample of illumination for a surface the lighting grid cannot stand in for.
// Prepended to the passes that need it (`lighting-upsample.wgsl`, `taa.wgsl`).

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
