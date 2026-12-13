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

struct Ripples {
  slope: vec2f,
  lostVariance: vec3f, // xx, xz, zz of the slope the fade removed
}

// Unfaded, a wave under two pixels long aliases into crawling grain (docs/adr/0003).
fn addRipple(
  ripples: ptr<function, Ripples>,
  wave: vec2f,
  steepness: vec2f,
  phase: f32,
  p: vec2f,
  footprint: mat2x2f,
) {
  let kept = 1.0 - smoothstep(0.5 * PI, PI, length(wave * footprint));
  (*ripples).slope += kept * sin(dot(p, wave) - phase) * steepness;
  let lost = 0.5 * (1.0 - kept * kept);
  (*ripples).lostVariance += lost * vec3f(steepness.x * steepness, steepness.y * steepness.y);
}

// How `lostVariance` of the slopes spreads the reflected ray across `tangent`,
// linearised about the unnormalised water normal `tilted`.
fn reflectedSlopeSpread(
  incoming: vec3f,
  tilted: vec3f,
  lostVariance: vec3f,
  tangent: mat2x3f,
) -> mat2x2f {
  let n = normalize(tilted);
  let dnx = (vec3f(1.0, 0.0, 0.0) - n * n.x) / length(tilted);
  let dnz = (vec3f(0.0, 0.0, 1.0) - n * n.z) / length(tilted);
  let drx = -2.0 * (dot(incoming, dnx) * n + dot(incoming, n) * dnx);
  let drz = -2.0 * (dot(incoming, dnz) * n + dot(incoming, n) * dnz);
  let jacobian = mat2x2f(drx * tangent, drz * tangent);
  let slopes = mat2x2f(lostVariance.x, lostVariance.y, lostVariance.y, lostVariance.z);
  return jacobian * slopes * transpose(jacobian);
}

// Ashikhmin-Shirley anisotropic Phong: the sun lobe around `direction`, widened by
// the slopes the ripple fade removed.
fn waterSunLobe(
  direction: vec3f,
  incoming: vec3f,
  tilted: vec3f,
  lostVariance: vec3f,
  gloss: f32,
) -> f32 {
  let cosine = dot(direction, uni.sunDirection.xyz);
  if (cosine <= 0.0) { return 0.0; }
  let axis = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(direction.y) > 0.9);
  let side = normalize(cross(direction, axis));
  let tangent = mat2x3f(side, cross(direction, side));
  let spread = reflectedSlopeSpread(incoming, tilted, lostVariance, tangent);
  let cxx = spread[0][0] + 1.0 / gloss;
  let cyy = spread[1][1] + 1.0 / gloss;
  let cxy = spread[0][1];
  let exponents = mat2x2f(cyy, -cxy, -cxy, cxx) * (1.0 / (cxx * cyy - cxy * cxy));
  let toSun = uni.sunDirection.xyz * tangent;
  let exponent = dot(toSun, exponents * toSun) / max(dot(toSun, toSun), 1e-8);
  let peak = sqrt((1.0 + exponents[0][0]) * (1.0 + exponents[1][1]) - exponents[0][1] * exponents[0][1]);
  return peak * (0.5 * INV_PI) * pow(cosine, exponent);
}

// Keep visible reflections out of light sampling and secondary paths.
fn visibleWaterReflection(hit: HitInfo, incoming: vec3f) -> vec3f {
  if (!waterReflectionEnabled(hit)) { return vec3f(0.0); }
  let p = hit.pos.xz;
  let phase = max(uni.waterPhase, 0.0) * (2.0 * PI);
  // Reference averages inside the pixel, so it keeps every ripple to stay the ground truth.
  var footprint: mat2x2f;
  if ((uni.flags & FLAG_REFERENCE) == 0u) { footprint = waterPixelFootprint(hit, incoming); }
  var ripples: Ripples;
  addRipple(&ripples, vec2f(308.0, 445.0), 0.036 * vec2f(0.57, 0.82), phase * 3.0, p, footprint);
  addRipple(&ripples, vec2f(-592.0, 393.0), 0.024 * vec2f(-0.83, 0.55), phase * 4.0, p, footprint);
  addRipple(&ripples, vec2f(961.0, -281.0), 0.016 * vec2f(0.96, -0.28), phase * 5.0, p, footprint);
  let tilted = hit.normal + vec3f(ripples.slope.x, 0.0, ripples.slope.y);
  let rippledNormal = normalize(tilted);
  let rippledDirection = reflect(incoming, rippledNormal);
  let direction = select(reflect(incoming, hit.normal), rippledDirection, dot(rippledDirection, hit.normal) > 0.0);
  let reflected = traceScene(hit.pos + hit.normal * SURFACE_EPS, direction);
  var radiance: vec3f;
  // Water on a slope is lit as level, so a grazing ray can run back into it.
  if (reflected.hit && !reflected.water) {
    let sunlight = uni.sunIrradiance.xyz * (max(dot(reflected.normal, uni.sunDirection.xyz), 0.0) * INV_PI);
    let skylight = skyRadiance(vec3f(0.0, 1.0, 0.0)) * 0.35;
    radiance = reflected.emission + reflected.albedo * (sunlight + skylight);
  } else {
    let sun = waterSunLobe(direction, incoming, tilted, ripples.lostVariance, 192.0);
    radiance = skyRadiance(direction) + uni.sunIrradiance.xyz * sun;
  }
  return radiance * waterFresnel(dot(hit.normal, -incoming));
}
