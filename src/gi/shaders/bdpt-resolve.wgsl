@group(1) @binding(0) var<storage, read> reservoirs: array<BdptReservoirPair>;
@group(1) @binding(1) var output: texture_storage_2d<rgba16float, write>;

fn bdptRadiance(reservoir: BdptReplayReservoir) -> vec3f {
  return reservoir.path.sample.contributionMis.xyz * reservoir.path.sample.contributionMis.w * reservoir.path.contributionWeight;
}

/** Sky, sun, moon, and visible water reflections are outside the reservoir MIS set. */
fn bdptResolvedLighting(pixel: vec2u, reservoirRadiance: vec3f) -> vec3f {
  let environmentLit = skyIsLit() || maxComponent(uni.sunIrradiance.xyz + uni.moonIrradiance.xyz) > 0.0;
  if (!environmentLit && (uni.flags & FLAG_HAS_WATER) == 0u) {
    return reservoirRadiance;
  }
  rngInit(pixel, uni.frame, 37u);
  let film = vec2f(pixel) + vec2f(rand(), rand());
  let direction = primaryRayDir(uni.cam, bdptFilmNdc(film));
  let hit = traceScenePrimary(uni.cam.pos.xyz, direction);
  let reflection = visibleWaterReflection(hit, direction);
  let diffuseWeight = visibleDiffuseWeight(hit, direction);
  if (!hit.hit) {
    return reservoirRadiance + primarySkyRadiance(direction);
  }
  if (!environmentLit) {
    return reservoirRadiance + reflection;
  }
  let direct = (uni.flags & FLAG_DI_ENABLED) != 0u;
  let indirect = (uni.flags & FLAG_GI_ENABLED) != 0u;
  let diffuseStart = hit.materialIndex == 0u;
  let albedo = hit.albedo;
  var radiance = vec3f(0.0);
  if (indirect) {
    radiance = skySunRadiance(
      hit.pos, hit.normal, albedo, hit.materialIndex, hit.frontFace,
      direction, uni.maxBounces + 1u,
    );
  } else if (direct && diffuseStart) {
    radiance = celestialDiffuse(hit.pos, hit.normal, albedo);
  }
  if (indirect && !direct && diffuseStart) {
    // The sun and moon at the visible vertex belong to the direct-light toggle.
    radiance -= celestialDiffuse(hit.pos, hit.normal, albedo);
  }
  return reservoirRadiance + radiance * diffuseWeight + reflection;
}

@compute @workgroup_size(BDPT_WORKGROUP_SIZE, BDPT_WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid.xy >= bdptDispatchRegion.extent)) { return; }
  let pixel = gid.xy + bdptDispatchRegion.origin;
  if (any(pixel >= uni.resolution)) { return; }
  let pair = reservoirs[pixel.y * uni.resolution.x + pixel.x];
  let radiance = bdptResolvedLighting(pixel, bdptRadiance(pair.normal) + bdptRadiance(pair.caustic));
  textureStore(output, pixel, vec4f(min(radiance, vec3f(65504.0)), 1.0));
}
