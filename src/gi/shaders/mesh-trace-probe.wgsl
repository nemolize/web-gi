// Diagnostics only: runs the production mesh traversal on caller-supplied rays and on
// the camera's primary rays, beside the raster pass's triangle ids. Never part of a frame.

struct ProbeRay {
  origin: vec4f,
  dir: vec4f, // w = the segment length the any-hit test stops at
}

struct RayAnswer {
  closest: vec4u, // instance, prototype-local triangle, bitcast t, any-hit inside the segment
  normal: vec4f, // the closest hit's shading normal, zero for a miss
}

struct PixelAnswer {
  traced: vec4u, // instance, prototype-local triangle, bitcast t, surface id
  raster: vec4u, // raster prototype-local triangle + 1, raster instance + 1, bitcast t, surface id
  tracedNormal: vec4f,
  rasterNormal: vec4f,
}

@group(1) @binding(0) var<storage, read> probeRays: array<ProbeRay>;
@group(1) @binding(1) var<storage, read_write> rayAnswers: array<RayAnswer>;
@group(1) @binding(2) var<storage, read_write> pixelAnswers: array<PixelAnswer>;
@group(1) @binding(3) var probeRaster: texture_2d<u32>;

fn localTriangle(hit: MeshHit) -> u32 {
  if (hit.tri == MESH_NO_HIT) {
    return MESH_NO_HIT;
  }
  if (hit.instance == MESH_NO_INSTANCE) {
    return hit.tri;
  }
  return hit.tri - u32(clusters[loadMeshPlacement(hit.instance).header].hi.x);
}

@compute @workgroup_size(64)
fn traceRays(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= arrayLength(&probeRays)) {
    return;
  }
  let ray = probeRays[gid.x];
  let rd = ray.dir.xyz;
  let hit = traceMeshClosest(ray.origin.xyz, rd, T_FAR, false);
  let occluded = traceMeshOccluded(ray.origin.xyz, rd, ray.dir.w);
  var normal = vec4f(0.0);
  if (hit.tri != MESH_NO_HIT) {
    normal = vec4f(resolveMeshHit(hit, ray.origin.xyz, rd).normal, 0.0);
  }
  rayAnswers[gid.x].closest = vec4u(
    hit.instance, localTriangle(hit),
    bitcast<u32>(select(-1.0, hit.t, hit.tri != MESH_NO_HIT)),
    select(0u, 1u, occluded),
  );
  rayAnswers[gid.x].normal = normal;
}

@compute @workgroup_size(8, 8)
fn tracePixels(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (pixel.x >= uni.resolution.x || pixel.y >= uni.resolution.y) {
    return;
  }
  let at = pixel.y * uni.resolution.x + pixel.x;
  let ro = uni.cam.pos.xyz;
  let rd = primaryRayDir(uni.cam, pixelNdc(pixel));
  var answer: PixelAnswer;

  let hit = traceMeshClosest(ro, rd, T_FAR, true);
  if (hit.tri != MESH_NO_HIT) {
    let surface = resolveMeshHit(hit, ro, rd);
    answer.traced = vec4u(hit.instance, localTriangle(hit), bitcast<u32>(hit.t), surface.quadIndex);
    answer.tracedNormal = vec4f(surface.normal, 0.0);
  } else {
    answer.traced = vec4u(MESH_NO_INSTANCE, MESH_NO_HIT, bitcast<u32>(-1.0), 0u);
  }

  let stored = textureLoad(probeRaster, vec2i(pixel), 0).xy;
  let rastered = traceScenePrimaryRastered(ro, rd, stored.x, stored.y);
  var rasterLocal = 0u;
  if (stored.x != 0u) {
    rasterLocal = localTriangle(MeshHit(0.0, stored.x - 1u, select(MESH_NO_INSTANCE, stored.y - 1u, stored.y != 0u))) + 1u;
  }
  answer.raster = vec4u(rasterLocal, stored.y, bitcast<u32>(select(-1.0, rastered.t, rastered.hit)), rastered.quadIndex);
  answer.rasterNormal = vec4f(rastered.normal, 0.0);
  pixelAnswers[at] = answer;
}
