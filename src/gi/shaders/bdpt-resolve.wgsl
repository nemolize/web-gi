@group(1) @binding(0) var<storage, read> reservoirs: array<BdptReservoirPair>;
@group(1) @binding(1) var output: texture_storage_2d<rgba16float, write>;

fn bdptRadiance(reservoir: BdptReplayReservoir) -> vec3f {
  return reservoir.path.sample.contributionMis.xyz * reservoir.path.sample.contributionMis.w * reservoir.path.contributionWeight;
}

/** Weight 1: sky and sun are in no BDPT technique's MIS set. */
fn bdptSkySunRadiance(pixel: vec2u) -> vec3f {
  if (!skyIsLit() && maxComponent(uni.sunIrradiance.xyz) <= 0.0) {
    return vec3f(0.0);
  }
  rngInit(pixel, uni.frame, 37u);
  let film = vec2f(pixel) + vec2f(rand(), rand());
  let direction = primaryRayDir(uni.cam, bdptFilmNdc(film));
  let hit = traceScenePrimary(uni.cam.pos.xyz, direction);
  if (!hit.hit) {
    return primarySkyRadiance(direction);
  }
  let direct = (uni.flags & FLAG_DI_ENABLED) != 0u;
  let indirect = (uni.flags & FLAG_GI_ENABLED) != 0u;
  let diffuseStart = hit.materialIndex == 0u;
  var radiance = vec3f(0.0);
  if (indirect) {
    radiance = skySunRadiance(
      hit.pos, hit.normal, hit.albedo, hit.materialIndex, hit.frontFace,
      direction, uni.maxBounces + 1u,
    );
  } else if (direct && diffuseStart) {
    radiance = sunDiffuse(hit.pos, hit.normal, hit.albedo);
  }
  if (indirect && !direct && diffuseStart) {
    // The sun at the visible vertex belongs to the direct-light toggle.
    radiance -= sunDiffuse(hit.pos, hit.normal, hit.albedo);
  }
  return radiance;
}

@compute @workgroup_size(BDPT_WORKGROUP_SIZE, BDPT_WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid.xy >= bdptDispatchRegion.extent)) { return; }
  let pixel = gid.xy + bdptDispatchRegion.origin;
  if (any(pixel >= uni.resolution)) { return; }
  let pair = reservoirs[pixel.y * uni.resolution.x + pixel.x];
  let radiance = bdptRadiance(pair.normal) + bdptRadiance(pair.caustic) + bdptSkySunRadiance(pixel);
  textureStore(output, pixel, vec4f(min(radiance, vec3f(65504.0)), 1.0));
}
