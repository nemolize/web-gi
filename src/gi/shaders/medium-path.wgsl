// A path through the medium of `medium.wgsl` (docs/adr/0021), shared by every
// method that renders it. `mediumScale.z` switches it on; a scene without the
// switch runs the plain path tracer of `scene.wgsl`.

/** Tentative collisions one segment may take; a segment still running then counts as clear. */
const MEDIUM_MAX_STEPS: u32 = 1024u;
/** Ceiling on a path's scatter events, and the limit when `mediumFog.z` is 0 (ADR 0021). */
const MEDIUM_MAX_EVENTS: u32 = 2048u;
/** Fog optical depth left beyond the cut of an upward escaping ray, which the ray then skips. */
const MEDIUM_FOG_CUTOFF: f32 = 1e-4;

const MEDIUM_PASS: u32 = 0u;
const MEDIUM_SCATTER: u32 = 1u;
const MEDIUM_ABSORB: u32 = 2u;

struct MediumEvent {
  kind: u32,
  pos: vec3f,
  weight: vec3f,
  /** Probability of the events taken, per channel, relative to the hero's. */
  ratio: vec3f,
}

// ---------------------------------------------------------------- distance sampling

/**
 * Length, in scene units, beyond which an escaping ray holds less than
 * `MEDIUM_FOG_CUTOFF` of fog optical depth; a ray that does not climb has no cut.
 */
fn fogEscapeLength(ro: vec3f, rd: vec3f) -> f32 {
  let rise = rd.y;
  if (rise <= 1e-4) {
    return T_FAR;
  }
  let scaleHeight = uni.mediumFog.y;
  let cutHeight = scaleHeight * log(uni.mediumFog.x * scaleHeight / (MEDIUM_FOG_CUTOFF * rise));
  let startHeight = mediumHeight(ro);
  if (cutHeight <= max(startHeight, 0.0)) {
    return 0.0;
  }
  return (cutHeight - startHeight) / rise / uni.mediumScale.x;
}

/** Delta tracking against the extinction at the segment's lowest point, an upper bound as density only falls with height. `atmosphere`: the segment ends on a surface. */
fn trackMedium(ro: vec3f, rd: vec3f, atmosphere: bool, segmentLength: f32, hero: u32) -> MediumEvent {
  var event = clearSegment(ro);
  let metresPerUnit = uni.mediumScale.x;
  var lowestY = -1e30;
  var end = segmentLength;
  if (atmosphere) {
    lowestY = min(ro.y, ro.y + rd.y * segmentLength);
  } else {
    end = fogEscapeLength(ro, rd);
    if (rd.y >= 0.0) {
      lowestY = ro.y;
    }
  }
  let lowest = mediumPointAtHeight((lowestY - uni.mediumScale.y) * metresPerUnit, atmosphere);
  let majorant = maxComponent(mediumScattering(lowest) + lowest.absorption);
  if (majorant <= 1e-12 || end <= 0.0) {
    return event;
  }
  var t = 0.0;
  for (var step = 0u; step < MEDIUM_MAX_STEPS; step = step + 1u) {
    t += -log(max(1.0 - rand(), 1e-12)) / (majorant * metresPerUnit);
    if (t >= end) {
      break;
    }
    let x = ro + rd * t;
    let here = mediumPointAtHeight(mediumHeight(x), atmosphere);
    let scattering = mediumScattering(here);
    let u = rand();
    if (u < scattering[hero] / majorant) {
      event.kind = MEDIUM_SCATTER;
      event.pos = x;
      event.weight *= scattering / scattering[hero];
      event.ratio *= scattering / scattering[hero];
      return event;
    }
    if (u < (scattering[hero] + here.absorption[hero]) / majorant) {
      event.kind = MEDIUM_ABSORB;
      return event;
    }
    let nullCoefficient = max(vec3f(majorant) - scattering - here.absorption, vec3f(0.0));
    if (nullCoefficient[hero] <= 0.0) {
      event.kind = MEDIUM_ABSORB;
      return event;
    }
    event.weight *= nullCoefficient / nullCoefficient[hero];
    event.ratio *= nullCoefficient / nullCoefficient[hero];
  }
  return event;
}

fn clearSegment(ro: vec3f) -> MediumEvent {
  return MediumEvent(MEDIUM_PASS, ro, vec3f(1.0), vec3f(1.0));
}

// ---------------------------------------------------------------- next-event estimation

struct EmitterSample {
  valid: bool,
  pos: vec3f,
  dir: vec3f,
  dist: f32,
  /** Emitted radiance times the cosine at the emitter over distance squared and the area pdf. */
  weighted: vec3f,
  /** Solid-angle density of drawing this direction. */
  pdf: f32,
}

fn sampleEmitter(origin: vec3f) -> EmitterSample {
  var e: EmitterSample;
  e.valid = false;
  if (uni.lightCount == 0u) {
    return e;
  }
  let ls = sampleLight(rand(), rand(), rand());
  let d = ls.pos - origin;
  let dist2 = max(dot(d, d), 1e-9);
  e.dist = sqrt(dist2);
  e.dir = d / e.dist;
  let cosL = dot(ls.normal, -e.dir);
  if (ls.pdfArea <= 0.0 || cosL <= 0.0) {
    return e;
  }
  e.valid = true;
  e.pos = ls.pos;
  e.weighted = ls.emission * (cosL / dist2) / ls.pdfArea;
  e.pdf = ls.pdfArea * dist2 / cosL;
  return e;
}

/** One light sample at a surface vertex, through the medium. */
fn surfaceLightEstimate(pos: vec3f, normal: vec3f, albedo: vec3f) -> vec3f {
  let e = sampleEmitter(pos);
  let cosX = dot(normal, e.dir);
  if (!e.valid || cosX <= 0.0) {
    return vec3f(0.0);
  }
  if (traceOccluded(pos + normal * originOffset(pos), e.dir, visibleSegmentLength(pos, e.pos))) {
    return vec3f(0.0);
  }
  return albedo * INV_PI * cosX * e.weighted * mediumTransmittance(pos, e.dir, e.dist);
}

/** One light sample at a medium vertex, combined with the phase strategy by the power heuristic. */
fn mediumLightEstimate(pos: vec3f, incoming: vec3f, m: MediumPoint) -> vec3f {
  let e = sampleEmitter(pos);
  if (!e.valid || traceOccluded(pos, e.dir, e.dist - originOffset(e.pos))) {
    return vec3f(0.0);
  }
  let cosine = dot(incoming, e.dir);
  let weight = powerHeuristic(e.pdf, mediumPhasePdf(m, cosine));
  let phase = mediumPhaseWeighted(m, cosine) / mediumScattering(m);
  return weight * phase * e.weighted * mediumTransmittance(pos, e.dir, e.dist);
}

fn powerHeuristic(own: f32, other: f32) -> f32 {
  let a = own * own;
  return a / max(a + other * other, 1e-30);
}

fn mediumSunEstimate(pos: vec3f, incoming: vec3f, m: MediumPoint) -> vec3f {
  if (maxComponent(uni.sunIrradiance.xyz) <= 0.0) {
    return vec3f(0.0);
  }
  let toSun = uni.sunDirection.xyz;
  let transmittance = sunFogTransmittance(pos);
  if (transmittance <= 0.0 || traceEnvironmentOccluded(pos, toSun)) {
    return vec3f(0.0);
  }
  return mediumPhaseWeighted(m, dot(incoming, toSun)) / mediumScattering(m)
    * uni.sunIrradiance.xyz * transmittance;
}

// ---------------------------------------------------------------- path

/** The weights of the events so far, as the spectral MIS combines them. */
fn pathWeight(throughput: vec3f, ratio: vec3f) -> vec3f {
  return throughput / mean3(ratio);
}

/** Where a path begins: at a surface, or at a scatter event in the medium. */
struct PathStart {
  pos: vec3f,
  normal: vec3f,
  albedo: vec3f,
  materialIndex: u32,
  frontFace: bool,
  incoming: vec3f,
  inMedium: bool,
  /** A scatter event on a segment that ends on a surface: air and aerosol scatter there too. */
  atmosphere: bool,
  throughput: vec3f,
  ratio: vec3f,
  /** The path starts at the surface the camera sees, so a mirror shows the sun's disc as the camera does. */
  fromCamera: bool,
}

fn surfaceStart(
  pos: vec3f,
  normal: vec3f,
  albedo: vec3f,
  materialIndex: u32,
  frontFace: bool,
  incoming: vec3f,
  event: MediumEvent,
  fromCamera: bool,
) -> PathStart {
  return PathStart(
    pos, normal, albedo, materialIndex, frontFace, incoming, false, true, event.weight, event.ratio,
    fromCamera,
  );
}

fn scatterStart(
  incoming: vec3f,
  atmosphere: bool,
  throughput: vec3f,
  ratio: vec3f,
  event: MediumEvent,
) -> PathStart {
  return PathStart(
    event.pos, vec3f(0.0, 1.0, 0.0), vec3f(1.0), 0u, true, incoming, true, atmosphere,
    throughput * event.weight, ratio * event.ratio, false,
  );
}

/** `tracePath` (`scene.wgsl`) with the medium on every segment; change one, change both. `maxBounces` as there. */
fn mediumPathRadiance(start: PathStart, hero: u32, maxBounces: u32) -> vec3f {
  var radiance = vec3f(0.0);
  var throughput = start.throughput;
  var ratio = start.ratio;
  var pos = start.pos;
  var normal = start.normal;
  var albedo = start.albedo;
  var materialIndex = start.materialIndex;
  var frontFace = start.frontFace;
  var incoming = start.incoming;
  var inMedium = start.inMedium;
  var atmosphere = start.atmosphere;
  var mediumEvents = 0u;
  // Density the last medium vertex drew its direction with; 0 when the last vertex was a surface.
  var phasePdf = 0.0;
  var diffuseBounces = 0u;
  var escapeOnly = false;
  var discVisible = false;
  var cameraChain = start.fromCamera;
  let maxSteps = maxBounces + max(4u, uni.shapeCount * 4u) + MEDIUM_MAX_EVENTS;
  let eventLimit = select(MEDIUM_MAX_EVENTS, min(u32(uni.mediumFog.z), MEDIUM_MAX_EVENTS), uni.mediumFog.z >= 1.0);

  for (var step = 0u; step < maxSteps; step = step + 1u) {
    var dir = vec3f(0.0);
    var origin = pos;
    var deltaScatter = false;
    var insideSolid = false;
    if (inMedium) {
      mediumEvents += 1u;
      discVisible = false;
      cameraChain = false;
      let m = mediumPointAtHeight(mediumHeight(pos), atmosphere);
      radiance += pathWeight(throughput, ratio) * (
        mediumLightEstimate(pos, incoming, m) + mediumSunEstimate(pos, incoming, m)
      );
      if (mediumEvents > eventLimit) {
        // Closure: a chain heading for open sky is taken to reach it, lit as a deep layer (ADR 0021).
        if (!traceScene(pos, incoming).hit) {
          var deepLayerSun = vec3f(0.0);
          if (!traceEnvironmentOccluded(pos, uni.sunDirection.xyz)) {
            deepLayerSun = uni.sunIrradiance.xyz * sunFogTransmittance(pos)
              * max(uni.sunDirection.y, 0.0) * INV_PI;
          }
          radiance += pathWeight(throughput, ratio) * (skyRadiance(incoming) + deepLayerSun);
        }
        break;
      }
      dir = sampleMediumDirection(m, incoming);
      let cosine = dot(incoming, dir);
      let scattering = mediumScattering(m);
      throughput *= mediumPhaseWeighted(m, cosine) / scattering * mean3(scattering)
        / max(mediumPhaseSampled(m, cosine), 1e-30);
      phasePdf = mediumPhasePdf(m, cosine);
    } else {
      phasePdf = 0.0;
      deltaScatter = materialIndex > 0u;
      if (isMirror(materialIndex)) {
        dir = reflect(incoming, normalize(normal));
        discVisible = true;
      } else if (deltaScatter) {
        discVisible = false;
        cameraChain = false;
        let shape = glassShapeAt(materialIndex - 1u);
        let ior = shape.tintIor.w;
        let eta = select(ior, 1.0 / ior, frontFace);
        let cosTheta = min(dot(-incoming, normal), 1.0);
        let sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
        let totalInternalReflection = eta * sinTheta > 1.0;
        let reflected = totalInternalReflection || rand() < fresnelReflectance(cosTheta, eta);
        dir = glassScatterDirection(incoming, normal, eta, reflected);
        insideSolid = frontFace != reflected;
        if (!reflected) {
          throughput *= eta * eta;
          if (!frontFace) {
            throughput *= albedo;
          }
        }
      } else {
        discVisible = false;
        cameraChain = false;
        radiance += pathWeight(throughput, ratio) * (
          surfaceLightEstimate(pos, normal, albedo)
          + sunDiffuse(pos, normal, albedo) * sunFogTransmittance(pos)
        );
        diffuseBounces += 1u;
        escapeOnly = diffuseBounces >= maxBounces;
        if (escapeOnly && !skyIsLit()) {
          break;
        }
        throughput *= albedo;
        if (!escapeOnly && diffuseBounces >= 2u) {
          let survival = clamp(maxComponent(throughput), 0.05, 1.0);
          if (rand() > survival) {
            break;
          }
          throughput /= survival;
        }
        dir = cosineSampleHemisphere(normal, rand(), rand());
      }
      origin = offsetAlongRay(pos, normal, dir);
    }

    let hit = traceScene(origin, dir);
    var event = clearSegment(origin);
    if (!insideSolid) {
      event = trackMedium(origin, dir, hit.hit, hit.t, hero);
    }
    throughput *= event.weight;
    ratio *= event.ratio;
    if (event.kind == MEDIUM_ABSORB) {
      break;
    }
    if (event.kind == MEDIUM_SCATTER) {
      pos = event.pos;
      incoming = dir;
      inMedium = true;
      atmosphere = hit.hit;
      continue;
    }
    inMedium = false;
    if (!hit.hit) {
      let weight = pathWeight(throughput, ratio);
      if (discVisible && cameraChain) {
        radiance += weight * primarySkyRadiance(dir);
      } else if (discVisible) {
        radiance += weight * (skyRadiance(dir) + sunDiscEnergy(dir));
      } else {
        radiance += weight * skyRadiance(dir);
      }
      break;
    }
    if (deltaScatter && maxComponent(hit.emission) > 0.0) {
      radiance += pathWeight(throughput, ratio) * hit.emission;
      break;
    }
    if (phasePdf > 0.0 && hit.frontFace && uni.lightCount > 0u && maxComponent(hit.emission) > 0.0) {
      let lightPdf = emitterPdfArea(hit.emission) * hit.t * hit.t / max(dot(hit.normal, -dir), 1e-6);
      radiance += pathWeight(throughput, ratio) * hit.emission * powerHeuristic(phasePdf, lightPdf);
    }
    if (escapeOnly) {
      break;
    }
    pos = hit.pos;
    normal = hit.normal;
    albedo = hit.albedo;
    materialIndex = hit.materialIndex;
    frontFace = hit.frontFace;
    incoming = dir;
  }
  return radiance;
}


/** `pathRadiance` and `cameraPathRadiance` (`scene.wgsl`) through the medium, from a surface vertex. */
fn mediumSurfacePathRadiance(
  startPos: vec3f,
  startNormal: vec3f,
  startAlbedo: vec3f,
  startMaterialIndex: u32,
  startFrontFace: bool,
  startIncoming: vec3f,
  maxBounces: u32,
  fromCamera: bool,
) -> vec3f {
  let hero = min(u32(rand() * 3.0), 2u);
  return mediumPathRadiance(
    PathStart(
      startPos, startNormal, startAlbedo, startMaterialIndex, startFrontFace, startIncoming,
      false, true, vec3f(1.0), vec3f(1.0), fromCamera,
    ),
    hero,
    maxBounces,
  );
}

/**
 * The light a surface receives after scattering in the medium on its first
 * segment, as one cosine-sampled direction: the reservoirs carry only what
 * reaches the surface without a scatter event (the pass branch, through the
 * analytic transmittance), so this adds the other branch. Demodulated, like the
 * reservoirs' light.
 */
fn mediumInscatterIllumination(x: vec3f, n: vec3f) -> vec3f {
  let dir = cosineSampleHemisphere(n, rand(), rand());
  let origin = firstBounceOrigin(x, n, dir);
  let hit = traceScene(origin, dir);
  let hero = min(u32(rand() * 3.0), 2u);
  let event = trackMedium(origin, dir, hit.hit, hit.t, hero);
  if (event.kind != MEDIUM_SCATTER) {
    return vec3f(0.0);
  }
  return mediumPathRadiance(scatterStart(dir, hit.hit, vec3f(1.0), vec3f(1.0), event), hero, uni.maxBounces);
}

struct CameraMedium {
  /** What of the surface or sky radiance the camera segment lets through. */
  transmittance: vec3f,
  /** Light scattered into the camera ray; a one-event estimate, zero when none occurred. */
  inscatter: vec3f,
}

/** The camera segment's medium: the analytic transmittance and one in-scatter sample, whose sum with `transmittance * radiance` is Reference PT's estimate. */
fn mediumCameraSegment(dir: vec3f, hit: HitInfo, sampleInscatter: bool) -> CameraMedium {
  let hero = min(u32(rand() * 3.0), 2u);
  var segment = CameraMedium(vec3f(fogEscapeTransmittance(uni.cam.pos.xyz, dir)), vec3f(0.0));
  if (hit.hit) {
    segment.transmittance = mediumTransmittance(uni.cam.pos.xyz, dir, hit.t);
  }
  if (!sampleInscatter) {
    return segment;
  }
  let event = trackMedium(uni.cam.pos.xyz, dir, hit.hit, hit.t, hero);
  if (event.kind == MEDIUM_SCATTER) {
    segment.inscatter = mediumPathRadiance(
      scatterStart(dir, hit.hit, vec3f(1.0), vec3f(1.0), event), hero, uni.maxBounces + 1u,
    );
  }
  return segment;
}
