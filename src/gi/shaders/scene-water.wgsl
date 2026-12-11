fn visibleSurfaceAlbedo(hit: HitInfo, incoming: vec3f) -> vec3f {
  return hit.albedo * visibleDiffuseWeight(hit, incoming);
}

fn waterReflectionEnabled(hit: HitInfo) -> bool {
  return hit.water && (uni.flags & (FLAG_GI_ENABLED | FLAG_REFERENCE | FLAG_PATH_TRACED)) != 0u;
}

fn animatedWaterReflection(hit: HitInfo) -> bool {
  return uni.waterTime >= 0.0 && waterReflectionEnabled(hit);
}

// One visible reflection ray. Keep this out of light sampling and secondary paths.
fn visibleWaterReflection(hit: HitInfo, incoming: vec3f) -> vec3f {
  if (!waterReflectionEnabled(hit)) { return vec3f(0.0); }
  let p = hit.pos.xz;
  let phase = max(uni.waterTime, 0.0) * (2.0 * PI / 16.0);
  let slope = 0.036 * sin(dot(p, vec2f(308.0, 445.0)) - phase * 3.0) * vec2f(0.57, 0.82)
    + 0.024 * sin(dot(p, vec2f(-592.0, 393.0)) - phase * 4.0) * vec2f(-0.83, 0.55)
    + 0.016 * sin(dot(p, vec2f(961.0, -281.0)) - phase * 5.0) * vec2f(0.96, -0.28);
  let ripple = normalize(hit.normal + vec3f(slope.x, 0.0, slope.y));
  let rippledDirection = reflect(incoming, ripple);
  let direction = select(reflect(incoming, hit.normal), rippledDirection, dot(rippledDirection, hit.normal) > 0.0);
  let reflected = traceScene(hit.pos + hit.normal * SURFACE_EPS, direction);
  var radiance: vec3f;
  if (reflected.hit) {
    let sunlight = uni.sunIrradiance.xyz * (max(dot(reflected.normal, uni.sunDirection.xyz), 0.0) * INV_PI);
    let skylight = skyRadiance(vec3f(0.0, 1.0, 0.0)) * 0.35;
    radiance = reflected.emission + reflected.albedo * (sunlight + skylight);
  } else {
    let gloss = 192.0;
    let sun = pow(max(dot(direction, uni.sunDirection.xyz), 0.0), gloss);
    radiance = skyRadiance(direction) + uni.sunIrradiance.xyz * ((gloss + 1.0) * (0.5 * INV_PI) * sun);
  }
  return radiance * waterFresnel(dot(hit.normal, -incoming));
}
