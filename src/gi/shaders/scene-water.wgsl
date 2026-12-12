fn visibleSurfaceAlbedo(hit: HitInfo, incoming: vec3f) -> vec3f {
  return hit.albedo * visibleDiffuseWeight(hit, incoming);
}

fn waterReflectionEnabled(hit: HitInfo) -> bool {
  return hit.water && (uni.flags & (FLAG_GI_ENABLED | FLAG_REFERENCE | FLAG_PATH_TRACED)) != 0u;
}

// World xz distance covered by one pixel step, right in column 0 and up in column 1.
fn waterPixelFootprint(hit: HitInfo, incoming: vec3f) -> mat2x2f {
  let size = 2.0 * camTanHalfFov(uni.cam) / vec2f(uni.resolution);
  let right = uni.cam.right.xyz * (size.x * camAspect(uni.cam));
  let up = uni.cam.up.xyz * size.y;
  // Water is lit as level even on a slope, so the ray can be edge-on to the normal.
  let facing = min(dot(hit.normal, incoming), -1e-4);
  let depth = surfaceDepth(uni.cam, hit.pos);
  let dx = depth * (right - incoming * (dot(hit.normal, right) / facing));
  let dy = depth * (up - incoming * (dot(hit.normal, up) / facing));
  return mat2x2f(dx.xz, dy.xz);
}

// A wave shorter than two pixels aliases into grain that crawls with the phase.
fn rippleWave(wave: vec2f, phase: f32, p: vec2f, footprint: mat2x2f) -> f32 {
  let radiansPerPixel = length(wave * footprint);
  return (1.0 - smoothstep(0.5 * PI, PI, radiansPerPixel)) * sin(dot(p, wave) - phase);
}

// Keep visible reflections out of light sampling and secondary paths.
fn visibleWaterReflection(hit: HitInfo, incoming: vec3f) -> vec3f {
  if (!waterReflectionEnabled(hit)) { return vec3f(0.0); }
  let p = hit.pos.xz;
  let phase = max(uni.waterPhase, 0.0) * (2.0 * PI);
  let footprint = waterPixelFootprint(hit, incoming);
  let slope = 0.036 * rippleWave(vec2f(308.0, 445.0), phase * 3.0, p, footprint) * vec2f(0.57, 0.82)
    + 0.024 * rippleWave(vec2f(-592.0, 393.0), phase * 4.0, p, footprint) * vec2f(-0.83, 0.55)
    + 0.016 * rippleWave(vec2f(961.0, -281.0), phase * 5.0, p, footprint) * vec2f(0.96, -0.28);
  let ripple = normalize(hit.normal + vec3f(slope.x, 0.0, slope.y));
  let rippledDirection = reflect(incoming, ripple);
  let direction = select(reflect(incoming, hit.normal), rippledDirection, dot(rippledDirection, hit.normal) > 0.0);
  let reflected = traceScene(hit.pos + hit.normal * SURFACE_EPS, direction);
  var radiance: vec3f;
  // Water on a slope is lit as level, so a grazing ray can run back into it.
  if (reflected.hit && !reflected.water) {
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
