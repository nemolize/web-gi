@group(1) @binding(0) var<storage, read> reservoirs: array<BdptReservoirPair>;
@group(1) @binding(1) var output: texture_storage_2d<rgba16float, write>;

fn bdptRadiance(reservoir: BdptReplayReservoir) -> vec3f {
  return reservoir.path.sample.contributionMis.xyz * reservoir.path.sample.contributionMis.w * reservoir.path.contributionWeight;
}

/**
 * What the sky and sun add on top of the reservoirs' light transport: neither
 * is in any BDPT technique's MIS set, so one unidirectional camera walk per
 * pixel, weight 1, covers both. The walk depth matches the camera subpath's
 * (`maxBounces + 1` diffuse vertices). The light subpath is untouched, and
 * this runs with no emissive quad too.
 */
fn bdptSkySunRadiance(pixel: vec2u) -> vec3f {
  rngInit(pixel, uni.frame, 37u);
  let film = vec2f(pixel) + vec2f(rand(), rand());
  let direction = primaryRayDir(uni.cam, bdptFilmNdc(film));
  let hit = traceScenePrimary(uni.cam.pos.xyz, direction);
  if (!hit.hit) {
    return skyRadiance(direction);
  }
  return skySunRadiance(
    hit.pos, hit.normal, hit.albedo, hit.materialIndex, hit.frontFace,
    direction, uni.maxBounces + 1u,
  );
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
