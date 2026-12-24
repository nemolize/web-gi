// The sun's and moon's discs averaged over a pixel, for the passes that write an unjittered sky pixel.

fn positionRayDir(position: vec2f) -> vec3f {
  return primaryRayDir(uni.cam, filmNdc(position, vec2f(uni.resolution)));
}

const DISC_PIXEL_SAMPLES: u32 = 8u;

/**
 * `primarySkyRadiance` for an unjittered pixel centred on `position`, with each disc averaged over the
 * pixel: a disc a few pixels across changes size and shape as its centre moves between pixel centres.
 */
fn primarySkyPixel(position: vec2f) -> vec3f {
  let dir = positionRayDir(position);
  let reach = sqrt(2.0 * (1.0 - SUN_COS_RADIUS)) + distance(positionRayDir(position + vec2f(0.5)), dir);
  if (min(distance(dir, uni.sunDirection.xyz), distance(dir, uni.moonDirection.xyz)) > reach) {
    return skyRadiance(dir);
  }
  var disc = vec3f(0.0);
  for (var j = 0u; j < DISC_PIXEL_SAMPLES; j++) {
    for (var i = 0u; i < DISC_PIXEL_SAMPLES; i++) {
      let offset = (vec2f(f32(i), f32(j)) + vec2f(0.5)) / f32(DISC_PIXEL_SAMPLES) - vec2f(0.5);
      let sampled = positionRayDir(position + offset);
      disc += sunDisc(sampled) + moonDiscRadiance(sampled);
    }
  }
  return skyRadiance(dir) + disc / f32(DISC_PIXEL_SAMPLES * DISC_PIXEL_SAMPLES);
}
