/** The moon as a lit sphere (Lommel-Seeliger). Mirrored by `discSum` in `moon-disc.test.ts`. */
fn moonDiscRadiance(dir: vec3f) -> vec3f {
  let moon = uni.moonDirection.xyz;
  let cosine = dot(dir, moon);
  if (cosine <= SUN_COS_RADIUS || dir.y < 0.0) {
    return vec3f(0.0);
  }
  let across = (dir - moon * cosine) / sqrt(1.0 - SUN_COS_RADIUS * SUN_COS_RADIUS);
  let mu = sqrt(max(1.0 - dot(across, across), 0.0));
  let mu0 = dot(across - moon * mu, uni.moonToSun.xyz);
  var sunlit = 0.0;
  if (mu0 > 0.0) {
    sunlit = mu0 / (mu0 + mu);
  }
  return uni.moonRadianceScale.xyz * (sunlit + uni.moonRadianceScale.w);
}
