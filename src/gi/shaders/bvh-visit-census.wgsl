// Measurement-only: one ray of each mesh-BVH ray type per pixel, from the
// current camera, with the nodes each traversal reads counted. Never part of a
// rendered frame.

@group(1) @binding(0) var<storage, read_write> census: array<atomic<u32>, 8>;

fn countRay(kind: u32) {
  atomicAdd(&census[kind * 2u], 1u);
  atomicAdd(&census[kind * 2u + 1u], nodeVisits);
  nodeVisits = 0u;
}

fn hash01(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967296.0;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (pixel.x >= uni.resolution.x || pixel.y >= uni.resolution.y || !hasMesh()) {
    return;
  }
  let seed = pixel.y * uni.resolution.x + pixel.x;
  let ro = uni.cam.pos.xyz;
  let rd = primaryRayDir(uni.cam, pixelNdc(pixel));

  nodeVisits = 0u;
  let primary = traceMeshClosest(ro, rd, T_FAR, true);
  countRay(0u);
  if (primary.tri == MESH_NO_HIT) {
    return;
  }
  let surface = resolveMeshHit(primary.tri, primary.t, ro, rd);
  let origin = surface.pos + surface.normal * originOffset(surface.pos);

  let bounce = cosineSampleHemisphere(surface.normal, hash01(seed * 5u), hash01(seed * 5u + 1u));
  _ = traceMeshClosest(origin, bounce, T_FAR, false);
  countRay(1u);

  if (uni.lightCount > 0u) {
    let light = sampleLight(hash01(seed * 5u + 2u), hash01(seed * 5u + 3u), hash01(seed * 5u + 4u));
    let toLight = light.pos - origin;
    let distance = length(toLight);
    let segment = visibleSegmentLength(surface.pos, light.pos);
    if (segment > 0.0) {
      _ = traceMeshOccluded(origin, toLight / distance, segment);
      countRay(2u);
    }
  }

  if (dot(surface.normal, uni.sunDirection.xyz) > 0.0) {
    _ = traceMeshOccluded(origin, uni.sunDirection.xyz, T_FAR);
    countRay(3u);
  }
}
