// ---------------------------------------------------------------- sky and sun

/**
 * Radiance of an escaped ray. `skyHorizon.w` selects the model: 0 blends the
 * horizon colour to the zenith colour; 1 reads the physical atmosphere's table.
 * Mirrored by `skyRadiance` / `skyRadianceFromTable` in `scene.ts` / `sky-table.ts`.
 */
fn skyRadiance(dir: vec3f) -> vec3f {
  if (uni.skyHorizon.w < 0.5) {
    return mix(uni.skyHorizon.xyz, uni.skyZenith.xyz, max(dir.y, 0.0));
  }
  return atmosphereRadiance(dir);
}

fn skyTexel(ofMoon: bool, row: u32, column: u32) -> vec3f {
  let index = row * SKY_LUT_AZIMUTH + column;
  if (ofMoon) {
    return uni.moonSkyTable[index].xyz;
  }
  return uni.skyTable[index].xyz;
}

fn moonLights() -> bool {
  return uni.moonDirection.w > 0.5;
}

/** Scattering is linear in the incident light, so the two bodies' skies add. */
fn atmosphereRadiance(dir: vec3f) -> vec3f {
  var radiance = skyTableRadiance(dir, uni.sunDirection.xyz, false);
  if (moonLights()) {
    radiance += skyTableRadiance(dir, uni.moonDirection.xyz, true);
  }
  return radiance;
}

fn skyTableRadiance(dir: vec3f, toBody: vec3f, ofMoon: bool) -> vec3f {
  let elevation = asin(clamp(dir.y, 0.0, 1.0));
  let rowCoordinate = sqrt(elevation / HALF_PI) * f32(SKY_LUT_ELEVATION - 1u);
  let horizontal = length(dir.xz);
  let bodyHorizontal = length(toBody.xz);
  var cosine = 1.0;
  if (horizontal > 1e-6 && bodyHorizontal > 1e-6) {
    cosine = clamp(dot(dir.xz, toBody.xz) / (horizontal * bodyHorizontal), -1.0, 1.0);
  }
  let columnCoordinate = sqrt(acos(cosine) / PI) * f32(SKY_LUT_AZIMUTH - 1u);
  let row = min(u32(rowCoordinate), SKY_LUT_ELEVATION - 2u);
  let column = min(u32(columnCoordinate), SKY_LUT_AZIMUTH - 2u);
  let fr = rowCoordinate - f32(row);
  let fc = columnCoordinate - f32(column);
  let near = mix(skyTexel(ofMoon, row, column), skyTexel(ofMoon, row, column + 1u), fc);
  let far = mix(skyTexel(ofMoon, row + 1u, column), skyTexel(ofMoon, row + 1u, column + 1u), fc);
  return mix(near, far, fr);
}

/** The sun as a camera sees it, at its true 0.53 degrees across (`celestial.ts`). Added to a scattered ray only when it leaves a mirror (`sunDiscEnergy`): `celestialDiffuse` lights the scene. */
const SUN_COS_RADIUS: f32 = 0.9999891865;
const SUN_SOLID_ANGLE: f32 = 6.79431e-5;
const SUN_DISC_MAX: f32 = 30000.0;
/** Radial falloff (1 - (r/R)^2)^P: the disc fades into the sky instead of ending on a hard edge. Mirrored by `sunDiscProfile` in `tone.ts`. */
const SUN_DISC_PROFILE_POWER: f32 = 6.0;

/** `irradiance.w` is the share of the disc above the horizon; below 1, the part under it is not drawn. */
fn discClipped(irradiance: vec4f, dir: vec3f) -> bool {
  return irradiance.w < 1.0 && dir.y < 0.0;
}

fn sunDisc(dir: vec3f) -> vec3f {
  let cosine = dot(dir, uni.sunDirection.xyz);
  if (cosine <= SUN_COS_RADIUS || discClipped(uni.sunIrradiance, dir)) {
    return vec3f(0.0);
  }
  let outward = (1.0 - cosine) / (1.0 - SUN_COS_RADIUS);
  let profile = pow(1.0 - outward, SUN_DISC_PROFILE_POWER);
  let discIrradiance = uni.sunIrradiance.xyz / max(uni.sunIrradiance.w, 1e-6);
  return min(discIrradiance / SUN_SOLID_ANGLE, vec3f(SUN_DISC_MAX)) * profile;
}

fn primarySkyRadiance(dir: vec3f) -> vec3f {
  return skyRadiance(dir) + sunDisc(dir) + moonDiscRadiance(dir);
}

/**
 * The sun's disc as light a mirror reflects onto a surface: uniform, so it
 * carries the whole irradiance (the display profile above holds about 1/7 of
 * it), and uncapped.
 */
fn sunDiscEnergy(dir: vec3f) -> vec3f {
  if (dot(dir, uni.sunDirection.xyz) <= SUN_COS_RADIUS || discClipped(uni.sunIrradiance, dir)) {
    return vec3f(0.0);
  }
  return uni.sunIrradiance.xyz / (max(uni.sunIrradiance.w, 1e-6) * SUN_SOLID_ANGLE);
}

fn skyIsLit() -> bool {
  if (uni.skyHorizon.w > 0.5) {
    return true;
  }
  return maxComponent(uni.skyHorizon.xyz) > 0.0 || maxComponent(uni.skyZenith.xyz) > 0.0;
}

/** One shadow ray towards a body too small to sample: none when it gives no light here. */
fn bodyDiffuse(pos: vec3f, n: vec3f, albedo: vec3f, toBody: vec3f, irradiance: vec3f) -> vec3f {
  let cosine = dot(n, toBody);
  if (cosine <= 0.0 || maxComponent(irradiance) <= 0.0) {
    return vec3f(0.0);
  }
  if (traceEnvironmentOccluded(pos + n * originOffset(pos), toBody)) {
    return vec3f(0.0);
  }
  return albedo * irradiance * (cosine * INV_PI);
}

/** Direct light from the sun and the moon. Pass `albedo = vec3f(1)` for the demodulated form. */
fn celestialDiffuse(pos: vec3f, n: vec3f, albedo: vec3f) -> vec3f {
  return bodyDiffuse(pos, n, albedo, uni.sunDirection.xyz, uni.sunIrradiance.xyz)
    + bodyDiffuse(pos, n, albedo, uni.moonDirection.xyz, uni.moonIrradiance.xyz);
}
