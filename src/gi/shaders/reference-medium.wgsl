// Reference PT's camera segment and water reflection through the medium of
// `medium-path.wgsl` (docs/adr/0021). `mediumScale.z` switches it on; a scene without
// the switch runs the plain path tracer in `reference.wgsl`.

/** Water's reflected ray through the medium, with the Fresnel weight of `visibleWaterReflection`. */
fn mediumWaterReflection(
  hit: HitInfo,
  incoming: vec3f,
  throughput: vec3f,
  ratio: vec3f,
  hero: u32,
) -> vec3f {
  if (!waterReflectionEnabled(hit)) {
    return vec3f(0.0);
  }
  let lobe = waterReflectionLobe(hit, incoming);
  let origin = hit.pos + hit.normal * originOffset(hit.pos);
  let reflected = traceScene(origin, lobe.direction);
  let lit = reflected.hit && !reflected.water;
  let event = trackMedium(origin, lobe.direction, lit, reflected.t, hero);
  let sunScale = select(1.0, sunFogTransmittance(reflected.pos), lit);
  var radiance = vec3f(0.0);
  if (event.kind == MEDIUM_PASS) {
    radiance = pathWeight(throughput * event.weight, ratio * event.ratio)
      * waterReflectedRadiance(incoming, lobe, reflected, sunScale);
  } else if (event.kind == MEDIUM_SCATTER) {
    radiance = mediumPathRadiance(scatterStart(lobe.direction, lit, throughput, ratio, event), hero, uni.maxBounces + 1u);
  }
  return radiance * waterFresnel(dot(hit.normal, -incoming));
}

/** The radiance a primary ray carries: the camera segment through the medium, then what it reaches. */
fn mediumCameraRadiance(dir: vec3f, hit: HitInfo) -> vec3f {
  let hero = min(u32(rand() * 3.0), 2u);
  let event = trackMedium(uni.cam.pos.xyz, dir, hit.hit, hit.t, hero);
  if (event.kind == MEDIUM_ABSORB) {
    return vec3f(0.0);
  }
  if (event.kind == MEDIUM_SCATTER) {
    return mediumPathRadiance(scatterStart(dir, hit.hit, vec3f(1.0), vec3f(1.0), event), hero, uni.maxBounces + 1u);
  }
  let weight = pathWeight(event.weight, event.ratio);
  if (!hit.hit) {
    return weight * primarySkyRadiance(dir);
  }
  let surface = surfaceStart(
    hit.pos, hit.normal, visibleSurfaceAlbedo(hit, dir), hit.materialIndex, hit.frontFace, dir, event, true,
  );
  return weight * hit.emission
    + mediumWaterReflection(hit, dir, event.weight, event.ratio, hero)
    + mediumPathRadiance(surface, hero, uni.maxBounces + 1u);
}
