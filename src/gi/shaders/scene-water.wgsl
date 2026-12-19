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

struct WaterReflectionLobe {
  direction: vec3f,
  tilted: vec3f,
  lostVariance: vec3f,
}

fn waterReflectionLobe(hit: HitInfo, incoming: vec3f) -> WaterReflectionLobe {
  let p = hit.pos.xz;
  let phase = max(uni.waterPhase, 0.0) * (2.0 * PI);
  // Reference averages inside the pixel, so it keeps every ripple to stay the ground truth.
  var footprint: mat2x2f;
  if ((uni.flags & FLAG_REFERENCE) == 0u) { footprint = waterPixelFootprint(hit, incoming); }
  var ripples: Ripples;
  // How these waves are derived: docs/adr/0005.
  addRipple(&ripples, vec2f(1475.1, -759.1), vec2f(0.00733, -0.00377), phase * 33.0 + 3.883, p, footprint);
  addRipple(&ripples, vec2f(723.3, -235.3), vec2f(0.00803, -0.00261), phase * 23.0 + 1.483, p, footprint);
  addRipple(&ripples, vec2f(2753.4, -450.9), vec2f(0.00859, -0.00141), phase * 43.0 + 5.366, p, footprint);
  addRipple(&ripples, vec2f(1172.8, -23.2), vec2f(0.00901, -0.00018), phase * 28.0 + 2.967, p, footprint);
  addRipple(&ripples, vec2f(534.4, 60.7), vec2f(0.00927, 0.00105), phase * 19.0 + 0.567, p, footprint);
  addRipple(&ripples, vec2f(1917.6, 463.9), vec2f(0.00937, 0.00227), phase * 36.0 + 4.450, p, footprint);
  addRipple(&ripples, vec2f(848.5, 313.5), vec2f(0.00931, 0.00344), phase * 25.0 + 2.050, p, footprint);
  addRipple(&ripples, vec2f(2966.5, 1486.2), vec2f(0.00910, 0.00456), phase * 47.0 + 5.933, p, footprint);
  addRipple(&ripples, vec2f(1174.3, 753.1), vec2f(0.00872, 0.00559), phase * 31.0 + 3.533, p, footprint);
  addRipple(&ripples, vec2f(500.2, 398.7), vec2f(0.00820, 0.00654), phase * 21.0 + 1.133, p, footprint);
  addRipple(&ripples, vec2f(1678.1, 1639.6), vec2f(0.00754, 0.00737), phase * 40.0 + 5.016, p, footprint);
  addRipple(&ripples, vec2f(690.0, 825.2), vec2f(0.00675, 0.00807), phase * 27.0 + 2.616, p, footprint);
  addRipple(&ripples, vec2f(276.3, 408.5), vec2f(0.00584, 0.00864), phase * 18.0 + 0.216, p, footprint);
  addRipple(&ripples, vec2f(852.2, 1595.8), vec2f(0.00484, 0.00906), phase * 35.0 + 4.100, p, footprint);
  addRipple(&ripples, vec2f(309.4, 769.6), vec2f(0.00375, 0.00932), phase * 24.0 + 1.700, p, footprint);
  addRipple(&ripples, vec2f(807.5, 2933.5), vec2f(0.00259, 0.00942), phase * 45.0 + 5.583, p, footprint);
  addRipple(&ripples, vec2f(188.6, 1265.3), vec2f(0.00140, 0.00936), phase * 29.0 + 3.183, p, footprint);
  addRipple(&ripples, vec2f(11.2, 586.4), vec2f(0.00017, 0.00915), phase * 20.0 + 0.783, p, footprint);
  addRipple(&ripples, vec2f(-255.6, 2136.2), vec2f(-0.00105, 0.00877), phase * 38.0 + 4.666, p, footprint);
  addRipple(&ripples, vec2f(-260.3, 951.5), vec2f(-0.00226, 0.00825), phase * 26.0 + 2.266, p, footprint);
  addRipple(&ripples, vec2f(-1489.0, 3297.7), vec2f(-0.00342, 0.00758), phase * 49.0 + 6.149, p, footprint);
  addRipple(&ripples, vec2f(-844.9, 1265.1), vec2f(-0.00453, 0.00679), phase * 32.0 + 3.749, p, footprint);
  addRipple(&ripples, vec2f(-479.6, 506.5), vec2f(-0.00557, 0.00588), phase * 22.0 + 1.350, p, footprint);
  addRipple(&ripples, vec2f(-2048.4, 1532.9), vec2f(-0.00650, 0.00487), phase * 41.0 + 5.233, p, footprint);
  let tilted = hit.normal + vec3f(ripples.slope.x, 0.0, ripples.slope.y);
  let rippledNormal = normalize(tilted);
  let rippledDirection = reflect(incoming, rippledNormal);
  let direction = select(reflect(incoming, hit.normal), rippledDirection, dot(rippledDirection, hit.normal) > 0.0);
  return WaterReflectionLobe(direction, tilted, ripples.lostVariance);
}

/** What a ray reflected by water carries, before the Fresnel weight; `sunScale` dims the sun it shows. */
fn waterReflectedRadiance(incoming: vec3f, lobe: WaterReflectionLobe, reflected: HitInfo, sunScale: f32) -> vec3f {
  let direction = lobe.direction;
  var radiance: vec3f;
  // Water on a slope is lit as level, so a grazing ray can run back into it.
  if (reflected.hit && !reflected.water) {
    let sunlight = sunScale * uni.sunIrradiance.xyz * (max(dot(reflected.normal, uni.sunDirection.xyz), 0.0) * INV_PI);
    let skylight = skyRadiance(vec3f(0.0, 1.0, 0.0)) * 0.35;
    radiance = reflected.emission + reflected.albedo * (sunlight + skylight);
  } else {
    let sun = waterSunLobe(direction, incoming, lobe.tilted, lobe.lostVariance, 192.0);
    radiance = skyRadiance(direction) + sunScale * uni.sunIrradiance.xyz * sun;
  }
  return radiance;
}

// Keep visible reflections out of light sampling and secondary paths.
fn visibleWaterReflection(hit: HitInfo, incoming: vec3f) -> vec3f {
  if (!waterReflectionEnabled(hit)) { return vec3f(0.0); }
  let lobe = waterReflectionLobe(hit, incoming);
  let reflected = traceScene(hit.pos + hit.normal * originOffset(hit.pos), lobe.direction);
  return waterReflectedRadiance(incoming, lobe, reflected, 1.0) * waterFresnel(dot(hit.normal, -incoming));
}
