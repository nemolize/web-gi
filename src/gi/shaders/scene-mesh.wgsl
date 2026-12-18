// ---------------------------------------------------------------- triangle mesh
// A mesh lives in three bindings (layout: `mesh-pack.ts`, `packMeshRegion`):
// `meshPositions` (traversal reads only this), `meshShading` (read on a hit) and
// the header, BVH nodes, materials and atlas after the clusters in `clusters`.
// Integers ride as floats, exact below 2^24, like the cluster counts.
//
// An instanced scene (FLAG_INSTANCED) has several such regions, one per prototype,
// each header holding in `hi.x` the prototype's first triangle in `meshPositions`
// and in `hi.w` its first row in `meshShading`. The record at `uni.clusterCount`
// is then the world header: `lo` = first instance record, instance count, first
// top-level node, top-level node count. An instance is two records: `lo.xyz | hi.xyz`
// of the first are rotation rows 0 and 1 with translation x and y in their `w`;
// the second holds row 2 and translation z, then scale, the prototype's header
// record and the instance's first surface id. A top-level node is `min.xyz, link,
// max.xyz, leaf` in preorder (`mesh-instances.ts`).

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

/** Header `lo.y`: vec2f per triangle in `meshShading`, from the prototype's own first row. */
fn meshShadingBase(header: Cluster, tri: u32) -> u32 {
  return u32(header.hi.w) + (tri - u32(header.hi.x)) * u32(header.lo.y);
}

fn meshIsInstanced() -> bool {
  return (uni.flags & FLAG_INSTANCED) != 0u;
}

struct MeshPlacement {
  r0: vec3f,
  r1: vec3f,
  r2: vec3f,
  translation: vec3f,
  scale: f32,
  header: u32,
  surfaceBase: u32,
}

fn loadMeshPlacement(instance: u32) -> MeshPlacement {
  let world = clusters[uni.clusterCount];
  let base = u32(world.lo.x) + instance * 2u;
  let a = clusters[base];
  let b = clusters[base + 1u];
  return MeshPlacement(
    a.lo.xyz, a.hi.xyz, b.lo.xyz,
    vec3f(a.lo.w, a.hi.w, b.lo.w),
    b.hi.x, u32(b.hi.y), u32(b.hi.z),
  );
}

/** World to prototype space: `R^T (p - T) / scale`; a direction skips the translation, so `t` is shared. */
fn meshLocalPoint(place: MeshPlacement, p: vec3f) -> vec3f {
  return meshLocalDirection(place, p - place.translation);
}

fn meshLocalDirection(place: MeshPlacement, d: vec3f) -> vec3f {
  return (place.r0 * d.x + place.r1 * d.y + place.r2 * d.z) / place.scale;
}

fn meshWorldNormal(place: MeshPlacement, n: vec3f) -> vec3f {
  return normalize(vec3f(dot(place.r0, n), dot(place.r1, n), dot(place.r2, n)));
}

fn meshWorldPoint(place: MeshPlacement, p: vec3f) -> vec3f {
  return place.translation
    + place.scale * vec3f(dot(place.r0, p), dot(place.r1, p), dot(place.r2, p));
}

/** Non-emissive mesh hits use this plus their triangle index. */
const MESH_ID_BASE: u32 = 0x20000000u;
const MESH_STACK_DEPTH: u32 = 32u;
const MESH_NO_HIT: u32 = 0xffffffffu;
// Mirrors GPU_SURFACE_WATER in mesh-pack.ts.
const MESH_SURFACE_WATER: u32 = 0x40000u;

const MESH_NO_INSTANCE: u32 = 0xffffffffu;

struct MeshHit {
  t: f32,
  tri: u32,
  instance: u32,
}

fn hasMesh() -> bool {
  return (uni.flags & FLAG_HAS_MESH) != 0u;
}

/**
 * Barycentric slack: a ray through a shared edge must hit one of the two
 * triangles, so each accepts a sliver beyond its edge; the closest wins.
 */
const MESH_EDGE_SLACK: f32 = 1e-5;

/** `segmentHitsBounds` with the origin offset taken in world space, whatever frame `ro` is in. */
fn segmentHitsBoundsFrom(lo: vec3f, hi: vec3f, ro: vec3f, invRd: vec3f, tMin: f32, tMax: f32) -> bool {
  let a = (lo - ro) * invRd;
  let b = (hi - ro) * invRd;
  let near = min(a, b);
  let far = max(a, b);
  let enter = max(max(near.x, near.y), max(near.z, tMin));
  let exit = min(min(far.x, far.y), min(far.z, tMax));
  return enter <= exit;
}

/** Moller-Trumbore with the analytic primary-ray culling rule on emitters. */
fn intersectMeshTriangle(headerIndex: u32, tri: u32, ro: vec3f, rd: vec3f, tMin: f32, tMax: f32, primary: bool) -> f32 {
  let triangle = loadMeshTriangle(tri);
  let p0 = triangle.p0;
  let e1 = triangle.p1 - p0;
  let e2 = triangle.p2 - p0;
  let pv = cross(rd, e2);
  let det = dot(e1, pv);
  if (abs(det) < 1e-12 || (primary && triangle.material < 0.0 && det < 0.0)) {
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
  if (!(t > tMin && t < tMax)) {
    return -1.0;
  }
  if (triangle.material >= 0.0 && !meshOpaqueAt(headerIndex, tri, u32(triangle.material), u, v)) {
    return -1.0;
  }
  return t;
}

/** One prototype's BVH: `ro`, `rd` in its space, `tMin` and `start.t` the world-space distances. */
fn traceProtoClosest(headerIndex: u32, ro: vec3f, rd: vec3f, tMin: f32, start: MeshHit, primary: bool) -> MeshHit {
  var best = start;
  let header = clusters[headerIndex];
  let nodeBase = u32(header.lo.x);
  let triBase = u32(header.hi.x);
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  var stack: array<u32, MESH_STACK_DEPTH>;
  var depth = 0u;
  var node = 0u;
  loop {
    let record = clusters[nodeBase + node];
    if (segmentHitsBoundsFrom(record.lo.xyz, record.hi.xyz, ro, invRd, tMin, best.t)) {
      let count = u32(record.hi.w);
      let first = u32(record.lo.w);
      if (count == 0u) {
        stack[depth] = first + 1u;
        depth = depth + 1u;
        node = first;
        continue;
      }
      for (var i = first; i < first + count; i = i + 1u) {
        let t = intersectMeshTriangle(headerIndex, triBase + i, ro, rd, tMin, best.t, primary);
        if (t > 0.0) {
          best.t = t;
          best.tri = triBase + i;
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

fn traceProtoOccluded(headerIndex: u32, ro: vec3f, rd: vec3f, tMin: f32, tMax: f32) -> bool {
  let header = clusters[headerIndex];
  let nodeBase = u32(header.lo.x);
  let triBase = u32(header.hi.x);
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  var stack: array<u32, MESH_STACK_DEPTH>;
  var depth = 0u;
  var node = 0u;
  loop {
    let record = clusters[nodeBase + node];
    if (segmentHitsBoundsFrom(record.lo.xyz, record.hi.xyz, ro, invRd, tMin, tMax)) {
      let count = u32(record.hi.w);
      let first = u32(record.lo.w);
      if (count == 0u) {
        stack[depth] = first + 1u;
        depth = depth + 1u;
        node = first;
        continue;
      }
      for (var i = first; i < first + count; i = i + 1u) {
        if (intersectMeshTriangle(headerIndex, triBase + i, ro, rd, tMin, tMax, false) > 0.0) {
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

fn traceMeshClosest(ro: vec3f, rd: vec3f, tMaxIn: f32, primary: bool) -> MeshHit {
  var best: MeshHit;
  best.t = tMaxIn;
  best.tri = MESH_NO_HIT;
  best.instance = MESH_NO_INSTANCE;
  let tMin = originOffset(ro);
  if (!meshIsInstanced()) {
    return traceProtoClosest(uni.clusterCount, ro, rd, tMin, best, primary);
  }
  let world = clusters[uni.clusterCount];
  let topBase = u32(world.lo.z);
  let topCount = u32(world.lo.w);
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  var index = 0u;
  loop {
    if (index >= topCount) {
      break;
    }
    let record = clusters[topBase + index];
    let leaf = record.hi.w > 0.5;
    if (!segmentHitsBoundsFrom(record.lo.xyz, record.hi.xyz, ro, invRd, tMin, best.t)) {
      index = select(u32(record.lo.w), index + 1u, leaf);
      continue;
    }
    if (leaf) {
      let instance = u32(record.lo.w);
      let place = loadMeshPlacement(instance);
      let hit = traceProtoClosest(
        place.header, meshLocalPoint(place, ro), meshLocalDirection(place, rd),
        tMin, best, primary,
      );
      if (hit.t < best.t) {
        best = hit;
        best.instance = instance;
      }
    }
    index = index + 1u;
  }
  return best;
}

fn traceMeshOccluded(ro: vec3f, rd: vec3f, tMax: f32) -> bool {
  let tMin = originOffset(ro);
  if (!meshIsInstanced()) {
    return traceProtoOccluded(uni.clusterCount, ro, rd, tMin, tMax);
  }
  let world = clusters[uni.clusterCount];
  let topBase = u32(world.lo.z);
  let topCount = u32(world.lo.w);
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  var index = 0u;
  loop {
    if (index >= topCount) {
      break;
    }
    let record = clusters[topBase + index];
    let leaf = record.hi.w > 0.5;
    if (!segmentHitsBoundsFrom(record.lo.xyz, record.hi.xyz, ro, invRd, tMin, tMax)) {
      index = select(u32(record.lo.w), index + 1u, leaf);
      continue;
    }
    if (leaf) {
      let place = loadMeshPlacement(u32(record.lo.w));
      if (traceProtoOccluded(
        place.header, meshLocalPoint(place, ro), meshLocalDirection(place, rd), tMin, tMax,
      )) {
        return true;
      }
    }
    index = index + 1u;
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

fn resolveMeshTriangle(headerIndex: u32, tri: u32, surfaceBase: u32, t: f32, ro: vec3f, rd: vec3f) -> HitInfo {
  let headerRecord = clusters[headerIndex];
  let header = headerRecord.lo;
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
    let shading = meshShadingBase(headerRecord, tri);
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
      hit.albedo = hit.albedo * meshTexturedAlbedo(headerRecord, tri, record, v, w);
    }
    hit.quadIndex = MESH_ID_BASE + surfaceBase + (tri - u32(headerRecord.hi.x));
  }
  hit.materialIndex = 0u;
  return hit;
}

/** The hit in world space; an instanced one is resolved in its prototype's space and mapped back. */
fn resolveMeshHit(hit: MeshHit, ro: vec3f, rd: vec3f) -> HitInfo {
  if (hit.instance == MESH_NO_INSTANCE) {
    return resolveMeshTriangle(uni.clusterCount, hit.tri, 0u, hit.t, ro, rd);
  }
  let place = loadMeshPlacement(hit.instance);
  var info = resolveMeshTriangle(
    place.header, hit.tri, place.surfaceBase, hit.t,
    meshLocalPoint(place, ro), meshLocalDirection(place, rd),
  );
  info.pos = ro + rd * hit.t;
  info.normal = meshWorldNormal(place, info.normal);
  return info;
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
  return resolveMeshHit(mesh, ro, rd);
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
  return resolveMeshHit(mesh, ro, rd);
}

/** Whether the primary ray's texel on triangle `tri` is opaque; the raster pass discards the rest. */
fn meshPrimaryOpaque(headerIndex: u32, tri: u32, ro: vec3f, rd: vec3f) -> bool {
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
  return meshOpaqueAt(headerIndex, tri, u32(triangle.material), u, v);
}

/**
 * The G-buffer's primary hit, the mesh part read from the raster pass: the
 * triangle `+ 1` (0 for none) and the instance `+ 1` (0 when the scene is not instanced).
 */
fn traceScenePrimaryRastered(ro: vec3f, rd: vec3f, rasterTriangle: u32, rasterInstance: u32) -> HitInfo {
  let analytic = traceScenePrimaryAnalytic(ro, rd);
  if (rasterTriangle == 0u || !hasMesh()) {
    return analytic;
  }
  let tri = rasterTriangle - 1u;
  var localRo = ro;
  var localRd = rd;
  var instance = MESH_NO_INSTANCE;
  if (rasterInstance != 0u) {
    instance = rasterInstance - 1u;
    let place = loadMeshPlacement(instance);
    localRo = meshLocalPoint(place, ro);
    localRd = meshLocalDirection(place, rd);
  }
  let triangle = loadMeshTriangle(tri);
  let p0 = triangle.p0;
  let normal = cross(triangle.p1 - p0, triangle.p2 - p0);
  let denominator = dot(localRd, normal);
  if (abs(denominator) < 1e-20) {
    return analytic;
  }
  let t = dot(p0 - localRo, normal) / denominator;
  if (!(t > originOffset(ro)) || (analytic.hit && analytic.t <= t)) {
    return analytic;
  }
  return resolveMeshHit(MeshHit(t, tri, instance), ro, rd);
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
