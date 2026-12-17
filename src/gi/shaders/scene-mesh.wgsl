// ---------------------------------------------------------------- triangle mesh
// A mesh lives after the clusters in the `clusters` buffer, one `Cluster` sized
// record at a time (layout: `mesh.ts`, `packMeshRegion`). Integers ride as
// floats, exact below 2^24, like the cluster counts.

/** Non-emissive mesh hits use this plus their triangle index. */
const MESH_ID_BASE: u32 = 0x20000000u;
const MESH_STACK_DEPTH: u32 = 32u;
const MESH_NO_HIT: u32 = 0xffffffffu;
// Mirrors GPU_SURFACE_WATER in mesh-pack.ts.
const MESH_SURFACE_WATER: u32 = 0x40000u;

struct MeshHit {
  t: f32,
  tri: u32,
}

fn hasMesh() -> bool {
  return (uni.flags & FLAG_HAS_MESH) != 0u;
}

/**
 * Barycentric slack: a ray through a shared edge must hit one of the two
 * triangles, so each accepts a sliver beyond its edge; the closest wins.
 */
const MESH_EDGE_SLACK: f32 = 1e-5;

/** Moller-Trumbore with the analytic primary-ray culling rule on emitters. */
fn intersectMeshTriangle(record: u32, tri: u32, ro: vec3f, rd: vec3f, tMax: f32, primary: bool) -> f32 {
  let first = clusters[record];
  let p0 = first.lo.xyz;
  let e1 = first.hi.xyz - p0;
  let e2 = clusters[record + 1u].lo.xyz - p0;
  let pv = cross(rd, e2);
  let det = dot(e1, pv);
  if (abs(det) < 1e-12 || (primary && first.lo.w < 0.0 && det < 0.0)) {
    return -1.0;
  }
  let inv = 1.0 / det;
  let s = ro - p0;
  let u = dot(s, pv) * inv;
  if (u < -MESH_EDGE_SLACK || u > 1.0 + MESH_EDGE_SLACK) {
    return -1.0;
  }
  let q = cross(s, e1);
  let v = dot(rd, q) * inv;
  if (v < -MESH_EDGE_SLACK || u + v > 1.0 + MESH_EDGE_SLACK) {
    return -1.0;
  }
  let t = dot(e2, q) * inv;
  if (!(t > originOffset(ro) && t < tMax)) {
    return -1.0;
  }
  if (first.lo.w >= 0.0 && !meshOpaqueAt(tri, u32(first.lo.w), u, v)) {
    return -1.0;
  }
  return t;
}

fn traceMeshClosest(ro: vec3f, rd: vec3f, tMaxIn: f32, primary: bool) -> MeshHit {
  var best: MeshHit;
  best.t = tMaxIn;
  best.tri = MESH_NO_HIT;
  let header = clusters[uni.clusterCount].lo;
  let nodeBase = u32(header.x);
  let triBase = u32(header.y);
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  var stack: array<u32, MESH_STACK_DEPTH>;
  var depth = 0u;
  var node = 0u;
  loop {
    let record = clusters[nodeBase + node];
    if (segmentHitsBounds(record.lo.xyz, record.hi.xyz, ro, invRd, best.t)) {
      let count = u32(record.hi.w);
      let first = u32(record.lo.w);
      if (count == 0u) {
        stack[depth] = first + 1u;
        depth = depth + 1u;
        node = first;
        continue;
      }
      for (var i = first; i < first + count; i = i + 1u) {
        let t = intersectMeshTriangle(triBase + i * 2u, i, ro, rd, best.t, primary);
        if (t > 0.0) {
          best.t = t;
          best.tri = i;
        }
      }
    }
    if (depth == 0u) {
      break;
    }
    depth = depth - 1u;
    node = stack[depth];
  }
  return best;
}

fn traceMeshOccluded(ro: vec3f, rd: vec3f, tMax: f32) -> bool {
  let header = clusters[uni.clusterCount].lo;
  let nodeBase = u32(header.x);
  let triBase = u32(header.y);
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  var stack: array<u32, MESH_STACK_DEPTH>;
  var depth = 0u;
  var node = 0u;
  loop {
    let record = clusters[nodeBase + node];
    if (segmentHitsBounds(record.lo.xyz, record.hi.xyz, ro, invRd, tMax)) {
      let count = u32(record.hi.w);
      let first = u32(record.lo.w);
      if (count == 0u) {
        stack[depth] = first + 1u;
        depth = depth + 1u;
        node = first;
        continue;
      }
      for (var i = first; i < first + count; i = i + 1u) {
        if (intersectMeshTriangle(triBase + i * 2u, i, ro, rd, tMax, false) > 0.0) {
          return true;
        }
      }
    }
    if (depth == 0u) {
      break;
    }
    depth = depth - 1u;
    node = stack[depth];
  }
  return false;
}

fn octDecode(uv: vec2f) -> vec3f {
  var n = vec3f(uv.x, uv.y, 1.0 - abs(uv.x) - abs(uv.y));
  if (n.z < 0.0) {
    n = vec3f(
      (1.0 - abs(uv.y)) * select(-1.0, 1.0, uv.x >= 0.0),
      (1.0 - abs(uv.x)) * select(-1.0, 1.0, uv.y >= 0.0),
      n.z,
    );
  }
  return normalize(n);
}

fn resolveMeshHit(tri: u32, t: f32, ro: vec3f, rd: vec3f) -> HitInfo {
  let header = clusters[uni.clusterCount].lo;
  let record = u32(header.y) + tri * 2u;
  let a = clusters[record];
  let b = clusters[record + 1u];
  let p0 = a.lo.xyz;
  let e1 = a.hi.xyz - p0;
  let e2 = b.lo.xyz - p0;
  var normal = normalize(cross(e1, e2));
  let pos = ro + rd * t;
  if (header.w > 0.5) {
    let s = pos - p0;
    let d11 = dot(e1, e1);
    let d12 = dot(e1, e2);
    let d22 = dot(e2, e2);
    let denom = d11 * d22 - d12 * d12;
    let d1 = dot(s, e1);
    let d2 = dot(s, e2);
    let v = (d22 * d1 - d12 * d2) / denom;
    let w = (d11 * d2 - d12 * d1) / denom;
    let blended = octDecode(vec2f(a.hi.w, b.lo.w)) * (1.0 - v - w)
      + octDecode(vec2f(b.hi.x, b.hi.y)) * v
      + octDecode(vec2f(b.hi.z, b.hi.w)) * w;
    if (dot(blended, blended) > 1e-12) {
      let shading = normalize(blended);
      normal = select(-shading, shading, dot(shading, normal) >= 0.0);
    }
  }
  var hit: HitInfo;
  hit.hit = true;
  hit.t = t;
  hit.pos = pos;
  hit.frontFace = dot(cross(e1, e2), rd) < 0.0;
  hit.normal = select(-normal, normal, hit.frontFace);
  if (a.lo.w < 0.0) {
    hit.quadIndex = u32(-a.lo.w - 1.0);
    let emitter = quads[hit.quadIndex];
    hit.albedo = emitter.albedo.xyz;
    hit.emission = select(vec3f(0.0), emitter.emission.xyz, hit.frontFace);
    if (GEOMETRIC_EMITTER_NORMALS && hit.frontFace) {
      // BDPT terminates at emitters and maps their endpoints in geometric area.
      hit.normal = emitter.normal.xyz;
    }
  } else {
    let material = u32(header.z) + u32(a.lo.w);
    let record = clusters[material];
    hit.albedo = record.lo.xyz;
    hit.emission = record.hi.xyz;
    let flags = u32(record.hi.w);
    hit.water = (flags & MESH_SURFACE_WATER) != 0u;
    if ((flags & MESH_TILE_TEXTURED) != 0u) {
      let s = pos - p0;
      let d11 = dot(e1, e1);
      let d12 = dot(e1, e2);
      let d22 = dot(e2, e2);
      let denom = d11 * d22 - d12 * d12;
      let d1 = dot(s, e1);
      let d2 = dot(s, e2);
      let v = (d22 * d1 - d12 * d2) / denom;
      let w = (d11 * d2 - d12 * d1) / denom;
      hit.albedo = hit.albedo * meshTexturedAlbedo(tri, record, v, w);
    }
    hit.quadIndex = MESH_ID_BASE + tri;
  }
  hit.materialIndex = 0u;
  return hit;
}

// The analytic scene tracers keep their names with an `Analytic` suffix (see
// `scene-source.ts`); these wrappers add the mesh on top of their result.

fn traceScene(ro: vec3f, rd: vec3f) -> HitInfo {
  let analytic = traceSceneAnalytic(ro, rd);
  if (!hasMesh()) {
    return analytic;
  }
  let mesh = traceMeshClosest(ro, rd, analytic.t, false);
  if (mesh.tri == MESH_NO_HIT) {
    return analytic;
  }
  return resolveMeshHit(mesh.tri, mesh.t, ro, rd);
}

fn traceScenePrimary(ro: vec3f, rd: vec3f) -> HitInfo {
  let analytic = traceScenePrimaryAnalytic(ro, rd);
  if (!hasMesh()) {
    return analytic;
  }
  let mesh = traceMeshClosest(ro, rd, analytic.t, true);
  if (mesh.tri == MESH_NO_HIT) {
    return analytic;
  }
  return resolveMeshHit(mesh.tri, mesh.t, ro, rd);
}

/** Whether the primary ray's texel on triangle `tri` is opaque; the raster pass discards the rest. */
fn meshPrimaryOpaque(tri: u32, ro: vec3f, rd: vec3f) -> bool {
  let record = u32(clusters[uni.clusterCount].lo.y) + tri * 2u;
  let first = clusters[record];
  let p0 = first.lo.xyz;
  let e1 = first.hi.xyz - p0;
  let e2 = clusters[record + 1u].lo.xyz - p0;
  let pv = cross(rd, e2);
  let det = dot(e1, pv);
  if (first.lo.w < 0.0 || abs(det) < 1e-12) {
    return true;
  }
  let s = ro - p0;
  let u = clamp(dot(s, pv) / det, 0.0, 1.0);
  let v = clamp(dot(rd, cross(s, e1)) / det, 0.0, 1.0);
  return meshOpaqueAt(tri, u32(first.lo.w), u, v);
}

/** The G-buffer's primary hit, the mesh part read from the raster pass (`index + 1`, 0 for none). */
fn traceScenePrimaryRastered(ro: vec3f, rd: vec3f, rasterTriangle: u32) -> HitInfo {
  let analytic = traceScenePrimaryAnalytic(ro, rd);
  if (rasterTriangle == 0u || !hasMesh()) {
    return analytic;
  }
  let tri = rasterTriangle - 1u;
  let record = u32(clusters[uni.clusterCount].lo.y) + tri * 2u;
  let p0 = clusters[record].lo.xyz;
  let normal = cross(clusters[record].hi.xyz - p0, clusters[record + 1u].lo.xyz - p0);
  let denominator = dot(rd, normal);
  if (abs(denominator) < 1e-20) {
    return analytic;
  }
  let t = dot(p0 - ro, normal) / denominator;
  if (!(t > originOffset(ro)) || (analytic.hit && analytic.t <= t)) {
    return analytic;
  }
  return resolveMeshHit(tri, t, ro, rd);
}

fn traceOccludedClusters(ro: vec3f, rd: vec3f, tMax: f32, clusterLimit: u32) -> bool {
  return traceOccludedClustersAnalytic(ro, rd, tMax, clusterLimit)
    || (hasMesh() && traceMeshOccluded(ro, rd, tMax));
}

fn sampleLightPoint(q: Quad, uv: vec2f) -> vec3f {
  // The appended surface's normal.w marks a triangle. Fold the square into it.
  let fold = q.normal.w > 0.0 && uv.x + uv.y > 1.0;
  let coordinates = select(uv, 1.0 - uv, fold);
  return q.origin.xyz + q.u.xyz * coordinates.x + q.v.xyz * coordinates.y;
}
