@group(1) @binding(0) var texDepth: texture_2d<f32>;
@group(1) @binding(1) var texNormal: texture_2d<f32>;
@group(1) @binding(2) var<storage, read> diReservoirs: array<DiReservoir>;
@group(1) @binding(3) var<storage, read> giReservoirs: array<GiReservoir>;
@group(1) @binding(4) var outIllumination: texture_storage_2d<rgba16float, write>;

fn unreusedDeltaIllumination(x: vec3f, n: vec3f) -> vec3f {
  let glassEnabled = (uni.flags & FLAG_HAS_GLASS) != 0u && (uni.flags & FLAG_PT_FALLBACK) != 0u;
  let mirrorEnabled = (uni.flags & FLAG_HAS_MIRROR) != 0u;
  if ((uni.flags & FLAG_GI_ENABLED) == 0u || (!glassEnabled && !mirrorEnabled)) {
    return vec3f(0.0);
  }
  let dir = cosineSampleHemisphere(n, rand(), rand());
  let hit = traceScene(firstBounceOrigin(x, n, dir), dir);
  if (!hit.hit || hit.materialIndex == 0u || (isGlass(hit.materialIndex) && !glassEnabled)) {
    return vec3f(0.0);
  }
  // ReSTIR GI excludes this first-hit class; cosine sampling cancels the
  // demodulated Lambertian BRDF, so only the remaining path radiance is needed.
  return pathRadiance(
    hit.pos,
    hit.normal,
    hit.albedo,
    hit.materialIndex,
    hit.frontFace,
    dir,
    uni.maxBounces,
  ) * mediumSegmentTransmittance(x, dir, hit.t * hit.t);
}

fn sampledAtmosphereIllumination(x: vec3f, n: vec3f) -> vec3f {
  let normal = normalize(n);
  let proposalNormal = select(normal, vec3f(0.0, 1.0, 0.0), rand() < 0.5);
  let u = rand2();
  let dir = cosineSampleHemisphere(proposalNormal, u.x, u.y);
  let cosine = dot(normal, dir);
  if (cosine <= 0.0 || traceEnvironmentOccluded(firstBounceOrigin(x, normal, dir), dir)) {
    return vec3f(0.0);
  }
  // The Lambertian 1/pi cancels with the mixture PDF's 1/pi.
  return skyRadiance(dir) * (cosine / (cosine + max(dir.y, 0.0))) * 2.0 * skyFogTransmittance(x, dir);
}

fn skyFogTransmittance(x: vec3f, dir: vec3f) -> f32 {
  return select(1.0, fogEscapeTransmittance(x, dir), mediumOn());
}

// The GI reservoir gives first-bounce misses zero weight. Estimate that light here.
fn unreusedSkyIllumination(x: vec3f, n: vec3f) -> vec3f {
  if ((uni.flags & FLAG_GI_ENABLED) == 0u || !skyIsLit()) {
    return vec3f(0.0);
  }
  if (uni.skyHorizon.w > 0.5 && (uni.flags & FLAG_PT_FALLBACK) != 0u) {
    return sampledAtmosphereIllumination(x, n);
  }
  let dir = cosineSampleHemisphere(n, rand(), rand());
  let hit = traceScene(firstBounceOrigin(x, n, dir), dir);
  return select(skyRadiance(dir) * skyFogTransmittance(x, dir), vec3f(0.0), hit.hit);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= lightingResolution())) {
    return;
  }
  let index = reservoirIndex(pixel);

  let depth = textureLoad(texDepth, pixel, 0).x;
  if (!surfaceHit(depth)) {
    textureStore(outIllumination, pixel, vec4f(0.0));
    return;
  }
  let x = surfacePosition(uni.cam, pixel, depth);
  let packedNormal = textureLoad(texNormal, pixel, 0);
  let n = packedNormal.xyz;
  let materialIndex = u32(abs(packedNormal.w) + 0.5);

  if (materialIndex > 0u) {
    rngInit(pixel, uni.frame, 11u);
    let incoming = normalize(x - uni.cam.pos.xyz);
    let radiance = min(
      cameraPathRadiance(
        x,
        n,
        materialAlbedo(materialIndex),
        materialIndex,
        packedNormal.w > 0.0,
        incoming,
        uni.maxBounces + 1u,
      ),
      vec3f(MAX_ILLUMINATION),
    );
    textureStore(outIllumination, pixel, vec4f(radiance, 1.0));
    return;
  }

  var illumination = vec3f(0.0);

  let di = diReservoirs[index];
  let diWeight = diReservoirWeight(di);
  if (diWeight > 0.0) {
    let contribution = directContribution(x, n, vec3f(1.0), di.lightPos.xyz, di.lightQuad);
    // Visibility is excluded from the RIS target function, so it is applied
    // exactly once here, on the surviving sample.
    if (maxComponent(contribution) > 0.0 && mutuallyVisible(x, n, di.lightPos.xyz)) {
      illumination += contribution * diWeight;
    }
  }

  let gi = giReservoirs[index];
  let giWeight = giReservoirWeight(gi);
  if (giWeight > 0.0) {
    illumination += giContribution(x, n, vec3f(1.0), gi) * giWeight;
  }

  if ((uni.flags & FLAG_DI_ENABLED) != 0u) {
    illumination += sunDiffuse(x, n, vec3f(1.0)) * select(1.0, sunFogTransmittance(x), mediumOn());
  }

  rngInit(pixel, uni.frame, 12u);
  illumination += unreusedDeltaIllumination(x, n);
  illumination += unreusedSkyIllumination(x, n);
  if (mediumOn() && (uni.flags & FLAG_GI_ENABLED) != 0u) {
    // One 8 x 8 tile in four per frame takes the sample at four times the weight: the mean is unchanged, and whole workgroups skip the trace.
    let tile = pixel >> vec2u(3u);
    if ((uni.frame & 3u) == (tile.x & 1u) + 2u * (tile.y & 1u)) {
      illumination += 4.0 * mediumInscatterIllumination(x, n);
    }
  }

  illumination = min(illumination, vec3f(MAX_ILLUMINATION));
  textureStore(outIllumination, pixel, vec4f(illumination, 1.0));
}
