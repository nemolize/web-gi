// ---------------------------------------------------------------- triangle mesh
// A mesh lives in three bindings (layout: `mesh-pack.ts`, `packMeshRegion`):
// `meshPositions` (traversal reads only this), `meshShading` (read on a hit) and
// the header, BVH nodes, materials and atlas after the clusters in `clusters`.
// Integers ride as floats, exact below 2^24, like the cluster counts.

// Per triangle, five vec2f: p0.xy, p0.z p1.x, p1.yz, p2.xy, p2.z material.
@group(0) @binding(3) var<storage, read> meshPositions: array<vec2f>;
// Per triangle, header `lo.y` vec2f: three oct normals, then three UVs when textured.
@group(0) @binding(4) var<storage, read> meshShading: array<vec2f>;

struct MeshTriangle {
  p0: vec3f,
  p1: vec3f,
  p2: vec3f,
  material: f32, // material id; an emitter is -(packed surface index + 1)
}

const MESH_POSITION_VEC2S: u32 = 5u;

fn loadMeshTriangle(tri: u32) -> MeshTriangle {
  let base = tri * MESH_POSITION_VEC2S;
  let a = meshPositions[base];
  let b = meshPositions[base + 1u];
  let c = meshPositions[base + 2u];
  let d = meshPositions[base + 3u];
  let e = meshPositions[base + 4u];
  return MeshTriangle(vec3f(a, b.x), vec3f(b.y, c.x, c.y), vec3f(d, e.x), e.y);
}

/** Header `lo.y`: vec2f per triangle in `meshShading`. */
fn meshShadingBase(header: vec4f, tri: u32) -> u32 {
  return tri * u32(header.y);
}

/** Non-emissive mesh hits use this plus their triangle index. */
const MESH_ID_BASE: u32 = 0x20000000u;
const MESH_STACK_DEPTH: u32 = 32u;
const MESH_NO_HIT: u32 = 0xffffffffu;
// Mirrors GPU_SURFACE_WATER in mesh-pack.ts.
const MESH_SURFACE_WATER: u32 = 0x40000u;
// Mirrors GPU_SURFACE_MIRROR in mesh-pack.ts.
const MESH_SURFACE_MIRROR: u32 = 0x80000u;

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

/** Emitters and mirrors are one-sided for primary rays: a mirror wall seen from behind lets the eye look into the room it closes. */
fn meshOneSidedForPrimary(material: f32) -> bool {
  if (material < 0.0) {
    return true;
  }
  let record = clusters[u32(clusters[uni.clusterCount].lo.z) + u32(material)];
  return (u32(record.hi.w) & MESH_SURFACE_MIRROR) != 0u;
}

/** Moller-Trumbore with the analytic primary-ray culling rule on emitters and mirrors. */
fn intersectMeshTriangle(tri: u32, ro: vec3f, rd: vec3f, tMax: f32, primary: bool) -> f32 {
  let triangle = loadMeshTriangle(tri);
  let p0 = triangle.p0;
  let e1 = triangle.p1 - p0;
  let e2 = triangle.p2 - p0;
  let pv = cross(rd, e2);
  let det = dot(e1, pv);
  if (abs(det) < 1e-12 || (primary && det < 0.0 && meshOneSidedForPrimary(triangle.material))) {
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
  if (triangle.material >= 0.0 && !meshOpaqueAt(tri, u32(triangle.material), u, v)) {
    return -1.0;
  }
  return t;
}

fn traceMeshClosest(ro: vec3f, rd: vec3f, tMaxIn: f32, primary: bool) -> MeshHit {
  var best: MeshHit;
  best.t = tMaxIn;
  best.tri = MESH_NO_HIT;
  let nodeBase = u32(clusters[uni.clusterCount].lo.x);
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
        let t = intersectMeshTriangle(i, ro, rd, best.t, primary);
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
  let nodeBase = u32(clusters[uni.clusterCount].lo.x);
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
        if (intersectMeshTriangle(i, ro, rd, tMax, false) > 0.0) {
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
  let triangle = loadMeshTriangle(tri);
  let p0 = triangle.p0;
  let e1 = triangle.p1 - p0;
  let e2 = triangle.p2 - p0;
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
    let shading = meshShadingBase(header, tri);
    let blended = octDecode(meshShading[shading]) * (1.0 - v - w)
      + octDecode(meshShading[shading + 1u]) * v
      + octDecode(meshShading[shading + 2u]) * w;
    if (dot(blended, blended) > 1e-12) {
      let shadingNormal = normalize(blended);
      normal = select(-shadingNormal, shadingNormal, dot(shadingNormal, normal) >= 0.0);
    }
  }
  var hit: HitInfo;
  hit.hit = true;
  hit.t = t;
  hit.pos = pos;
  hit.frontFace = dot(cross(e1, e2), rd) < 0.0;
  hit.normal = select(-normal, normal, hit.frontFace);
  if (triangle.material < 0.0) {
    hit.quadIndex = u32(-triangle.material - 1.0);
    let emitter = loadQuad(hit.quadIndex);
    hit.albedo = emitter.albedo.xyz;
    hit.emission = select(vec3f(0.0), emitter.emission.xyz, hit.frontFace);
    if (GEOMETRIC_EMITTER_NORMALS && hit.frontFace) {
      // BDPT terminates at emitters and maps their endpoints in geometric area.
      hit.normal = emitter.normal.xyz;
    }
  } else {
    let material = u32(header.z) + u32(triangle.material);
    let record = clusters[material];
    hit.albedo = record.lo.xyz;
    hit.emission = record.hi.xyz;
    let flags = u32(record.hi.w);
    hit.water = (flags & MESH_SURFACE_WATER) != 0u;
    hit.materialIndex = select(0u, MIRROR_MATERIAL, (flags & MESH_SURFACE_MIRROR) != 0u);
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
  let triangle = loadMeshTriangle(tri);
  let p0 = triangle.p0;
  let e1 = triangle.p1 - p0;
  let e2 = triangle.p2 - p0;
  let pv = cross(rd, e2);
  let det = dot(e1, pv);
  if (triangle.material < 0.0 || abs(det) < 1e-12) {
    return true;
  }
  let s = ro - p0;
  let u = clamp(dot(s, pv) / det, 0.0, 1.0);
  let v = clamp(dot(rd, cross(s, e1)) / det, 0.0, 1.0);
  return meshOpaqueAt(tri, u32(triangle.material), u, v);
}

/** The G-buffer's primary hit, the mesh part read from the raster pass (`index + 1`, 0 for none). */
fn traceScenePrimaryRastered(ro: vec3f, rd: vec3f, rasterTriangle: u32) -> HitInfo {
  let analytic = traceScenePrimaryAnalytic(ro, rd);
  if (rasterTriangle == 0u || !hasMesh()) {
    return analytic;
  }
  let tri = rasterTriangle - 1u;
  let triangle = loadMeshTriangle(tri);
  let p0 = triangle.p0;
  let normal = cross(triangle.p1 - p0, triangle.p2 - p0);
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
