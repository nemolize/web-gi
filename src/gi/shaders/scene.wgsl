// Scene bindings and the ray-tracing / light-sampling kernel shared by every
// compute pass. Group 0 is identical for all of them so a single explicit bind
// group layout can be reused.

@group(0) @binding(0) var<uniform> uni: Uniforms;
@group(0) @binding(1) var<storage, read> quads: array<Quad>;
@group(0) @binding(2) var<storage, read> lights: array<Light>;
@group(0) @binding(3) var<storage, read> clusters: array<Cluster>;
@group(0) @binding(4) var<storage, read> glassShapes: array<GlassShape>;

struct HitInfo {
  hit: bool,
  t: f32,
  pos: vec3f,
  normal: vec3f,
  albedo: vec3f,
  emission: vec3f,
  quadIndex: u32,
  materialIndex: u32,
  frontFace: bool,
}

/**
 * Ray/parallelogram intersection. Quad edges are perpendicular by construction
 * (see `makeQuad`), so the barycentric solve is two independent projections.
 *
 * Takes the index rather than the quad so each field is read only once the
 * preceding test has passed: a miss never touches `albedo` or `emission`.
 */
fn intersectQuad(index: u32, ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  let normal = quads[index].normal.xyz;
  let denom = dot(normal, rd);
  if (abs(denom) < 1e-9) {
    return -1.0;
  }
  let origin = quads[index].origin.xyz;
  let t = dot(normal, origin - ro) / denom;
  if (t <= RAY_EPS || t >= tMax) {
    return -1.0;
  }
  // `u.w` / `v.w` carry 1/|u|^2 and 1/|v|^2 from `packQuads`: recomputing them
  // here costs two dots and two divides on every quad of every ray.
  let p = ro + rd * t - origin;
  let u = quads[index].u;
  let a = dot(p, u.xyz) * u.w;
  if (a < 0.0 || a > 1.0) {
    return -1.0;
  }
  let v = quads[index].v;
  let b = dot(p, v.xyz) * v.w;
  if (b < 0.0 || b > 1.0) {
    return -1.0;
  }
  return t;
}

fn intersectSphere(index: u32, ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  let shape = glassShapes[index];
  let offset = ro - shape.centerKind.xyz;
  let halfB = dot(offset, rd);
  let c = dot(offset, offset) - shape.extentRadius.w * shape.extentRadius.w;
  let discriminant = halfB * halfB - c;
  if (discriminant < 0.0) {
    return -1.0;
  }
  let root = sqrt(discriminant);
  let near = -halfB - root;
  if (near > RAY_EPS && near < tMax) {
    return near;
  }
  let far = -halfB + root;
  return select(-1.0, far, far > RAY_EPS && far < tMax);
}

fn intersectBox(index: u32, ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  let shape = glassShapes[index];
  let lo = shape.centerKind.xyz - shape.extentRadius.xyz;
  let hi = shape.centerKind.xyz + shape.extentRadius.xyz;
  let inverseDirection = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  let a = (lo - ro) * inverseDirection;
  let b = (hi - ro) * inverseDirection;
  let near = min(a, b);
  let far = max(a, b);
  let enter = max(max(near.x, near.y), near.z);
  let exit = min(min(far.x, far.y), far.z);
  if (enter > exit) {
    return -1.0;
  }
  let t = select(exit, enter, enter > RAY_EPS);
  return select(-1.0, t, t > RAY_EPS && t < tMax);
}

fn intersectGlassShape(index: u32, ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  if (glassShapes[index].centerKind.w > 0.5) {
    return intersectBox(index, ro, rd, tMax);
  }
  return intersectSphere(index, ro, rd, tMax);
}

fn boxOutwardNormal(shape: GlassShape, position: vec3f) -> vec3f {
  let local = (position - shape.centerKind.xyz) / shape.extentRadius.xyz;
  let magnitude = abs(local);
  if (magnitude.x >= magnitude.y && magnitude.x >= magnitude.z) {
    return vec3f(sign(local.x), 0.0, 0.0);
  }
  if (magnitude.y >= magnitude.z) {
    return vec3f(0.0, sign(local.y), 0.0);
  }
  return vec3f(0.0, 0.0, sign(local.z));
}

/** `quadIndex` of a diffuse sphere hit is this plus its shape index. */
const DIFFUSE_SPHERE_ID_BASE: u32 = 0x40000000u;

fn resolveHitSurface(hit: HitInfo, ro: vec3f, rd: vec3f) -> HitInfo {
  var resolved = hit;
  resolved.pos = ro + rd * resolved.t;
  if (resolved.materialIndex == 0u) {
    let q = quads[resolved.quadIndex];
    resolved.normal = select(q.normal.xyz, -q.normal.xyz, dot(q.normal.xyz, rd) > 0.0);
    resolved.albedo = q.albedo.xyz;
    resolved.emission = q.emission.xyz;
    resolved.frontFace = dot(q.normal.xyz, rd) <= 0.0;
    return resolved;
  }
  let shape = glassShapes[resolved.materialIndex - 1u];
  var outwardNormal = normalize(resolved.pos - shape.centerKind.xyz);
  if (shape.centerKind.w > 0.5) {
    outwardNormal = boxOutwardNormal(shape, resolved.pos);
  }
  resolved.frontFace = dot(outwardNormal, rd) < 0.0;
  resolved.normal = select(-outwardNormal, outwardNormal, resolved.frontFace);
  resolved.albedo = shape.tintIor.xyz;
  resolved.emission = vec3f(0.0);
  // Not `quadCount`: reading another uniform here stalls the BDPT spatial pass.
  let diffuseSphere = shape.centerKind.w < -0.5;
  resolved.quadIndex = select(
    resolved.quadIndex,
    DIFFUSE_SPHERE_ID_BASE + resolved.materialIndex - 1u,
    diffuseSphere,
  );
  resolved.materialIndex = select(resolved.materialIndex, 0u, diffuseSphere);
  return resolved;
}

fn materialAlbedo(materialIndex: u32) -> vec3f {
  if (materialIndex == 0u) {
    return vec3f(1.0);
  }
  return glassShapes[materialIndex - 1u].tintIor.xyz;
}

/**
 * Reciprocal that stays finite: the slab test multiplies by it, and an infinity
 * meeting a zero-length extent would produce a NaN that swallows the comparison.
 * The substituted magnitude is far beyond any t the scene can produce.
 */
fn safeInverse(v: f32) -> f32 {
  if (abs(v) < 1e-30) {
    return select(1e30, -1e30, v < 0.0);
  }
  return 1.0 / v;
}

/** Whether the segment `[RAY_EPS, tMax]` along `rd` can meet the box at all. */
fn segmentHitsBounds(lo: vec3f, hi: vec3f, ro: vec3f, invRd: vec3f, tMax: f32) -> bool {
  let a = (lo - ro) * invRd;
  let b = (hi - ro) * invRd;
  let near = min(a, b);
  let far = max(a, b);
  let enter = max(max(near.x, near.y), max(near.z, RAY_EPS));
  let exit = min(min(far.x, far.y), min(far.z, tMax));
  return enter <= exit;
}

// ---------------------------------------------------------------- triangle mesh
// A mesh lives after the clusters in the `clusters` buffer, one `Cluster` sized
// record at a time (layout: `mesh.ts`, `packMeshRegion`). Integers ride as
// floats, exact below 2^24, like the cluster counts.

/** `quadIndex` of a mesh hit is this plus its triangle index. */
const MESH_ID_BASE: u32 = 0x20000000u;
const MESH_STACK_DEPTH: u32 = 32u;
const MESH_NO_HIT: u32 = 0xffffffffu;

struct MeshHit {
  t: f32,
  tri: u32,
}

fn hasMesh() -> bool {
  return (uni.flags & FLAG_HAS_MESH) != 0u;
}

/** Double-sided Moller-Trumbore; returns t, or -1 outside `(RAY_EPS, tMax)`. */
fn intersectMeshTriangle(record: u32, ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  let first = clusters[record];
  let p0 = first.lo.xyz;
  let e1 = first.hi.xyz - p0;
  let e2 = clusters[record + 1u].lo.xyz - p0;
  let pv = cross(rd, e2);
  let det = dot(e1, pv);
  if (abs(det) < 1e-12) {
    return -1.0;
  }
  let inv = 1.0 / det;
  let s = ro - p0;
  let u = dot(s, pv) * inv;
  if (u < 0.0 || u > 1.0) {
    return -1.0;
  }
  let q = cross(s, e1);
  let v = dot(rd, q) * inv;
  if (v < 0.0 || u + v > 1.0) {
    return -1.0;
  }
  let t = dot(e2, q) * inv;
  return select(-1.0, t, t > RAY_EPS && t < tMax);
}

/** Closest triangle nearer than `tMaxIn`; `tri == MESH_NO_HIT` when none is. */
fn traceMeshClosest(ro: vec3f, rd: vec3f, tMaxIn: f32) -> MeshHit {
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
        let t = intersectMeshTriangle(triBase + i * 2u, ro, rd, best.t);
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

/** True when any triangle blocks `(RAY_EPS, tMax)` along the ray. */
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
        if (intersectMeshTriangle(triBase + i * 2u, ro, rd, tMax) > 0.0) {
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
  let material = u32(header.z) + u32(a.lo.w);
  hit.albedo = clusters[material].lo.xyz;
  hit.emission = clusters[material].hi.xyz;
  hit.quadIndex = MESH_ID_BASE + tri;
  hit.materialIndex = 0u;
  return hit;
}

/**
 * Closest hit, cluster by cluster. The traversal loop touches only the four
 * intersection fields; shading data is fetched once for the winner. Reading the
 * whole `Quad` per step instead keeps albedo and emission live across the loop,
 * and every ray pays that bandwidth on every quad it misses.
 */
fn traceScene(ro: vec3f, rd: vec3f) -> HitInfo {
  var best: HitInfo;
  best.hit = false;
  best.t = T_FAR;
  best.quadIndex = 0u;
  best.materialIndex = 0u;
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  // Walked back to front: the walls are the last cluster and a closest-hit ray
  // almost always reaches one, so taking them first gives `best.t` a real bound
  // immediately, and the block clusters ahead of them are then rejected by the
  // slab test instead of being intersected quad by quad.
  for (var c = uni.clusterCount; c > 0u; c = c - 1u) {
    let cluster = clusters[c - 1u];
    // `best.t` tightens as the walk proceeds, so a cluster already behind the
    // closest hit is rejected here too, not just one the ray line misses.
    if (!segmentHitsBounds(cluster.lo.xyz, cluster.hi.xyz, ro, invRd, best.t)) {
      continue;
    }
    let start = u32(cluster.lo.w);
    let end = start + u32(cluster.hi.w);
    for (var i = start; i < end; i = i + 1u) {
      let t = intersectQuad(i, ro, rd, best.t);
      if (t > 0.0) {
        best.hit = true;
        best.t = t;
        best.quadIndex = i;
        best.materialIndex = 0u;
      }
    }
  }
  for (var i = 0u; i < uni.shapeCount; i = i + 1u) {
    let t = intersectGlassShape(i, ro, rd, best.t);
    if (t > 0.0) {
      best.hit = true;
      best.t = t;
      best.materialIndex = i + 1u;
    }
  }
  if (hasMesh()) {
    let mesh = traceMeshClosest(ro, rd, best.t);
    if (mesh.tri != MESH_NO_HIT) {
      return resolveMeshHit(mesh.tri, mesh.t, ro, rd);
    }
  }
  if (best.hit) {
    return resolveHitSurface(best, ro, rd);
  }
  best.pos = ro + rd * best.t;
  return best;
}

/**
 * Primary-ray variant with back-face culling. The room is closed, so without
 * it the near wall would hide the interior; culling turns the eye-side wall
 * into a cutaway while secondary rays still bounce off it. Blocks are convex,
 * so culling their back faces changes nothing.
 */
fn traceScenePrimary(ro: vec3f, rd: vec3f) -> HitInfo {
  var best: HitInfo;
  best.hit = false;
  best.t = T_FAR;
  best.quadIndex = 0u;
  best.materialIndex = 0u;
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  // Back to front, for the same reason as `traceScene`.
  for (var c = uni.clusterCount; c > 0u; c = c - 1u) {
    let cluster = clusters[c - 1u];
    if (!segmentHitsBounds(cluster.lo.xyz, cluster.hi.xyz, ro, invRd, best.t)) {
      continue;
    }
    let start = u32(cluster.lo.w);
    let end = start + u32(cluster.hi.w);
    for (var i = start; i < end; i = i + 1u) {
      if (dot(quads[i].normal.xyz, rd) > 0.0) {
        continue;
      }
      let t = intersectQuad(i, ro, rd, best.t);
      if (t > 0.0) {
        best.hit = true;
        best.t = t;
        best.quadIndex = i;
        best.materialIndex = 0u;
      }
    }
  }
  for (var i = 0u; i < uni.shapeCount; i = i + 1u) {
    let t = intersectGlassShape(i, ro, rd, best.t);
    if (t > 0.0) {
      best.hit = true;
      best.t = t;
      best.materialIndex = i + 1u;
    }
  }
  if (hasMesh()) {
    let mesh = traceMeshClosest(ro, rd, best.t);
    if (mesh.tri != MESH_NO_HIT) {
      return resolveMeshHit(mesh.tri, mesh.t, ro, rd);
    }
  }
  if (best.hit) {
    return resolveHitSurface(best, ro, rd);
  }
  best.pos = ro + rd * best.t;
  return best;
}

fn traceOccludedClusters(ro: vec3f, rd: vec3f, tMax: f32, clusterLimit: u32) -> bool {
  let invRd = vec3f(safeInverse(rd.x), safeInverse(rd.y), safeInverse(rd.z));
  for (var c = 0u; c < clusterLimit; c = c + 1u) {
    let cluster = clusters[c];
    if (!segmentHitsBounds(cluster.lo.xyz, cluster.hi.xyz, ro, invRd, tMax)) {
      continue;
    }
    let start = u32(cluster.lo.w);
    let end = start + u32(cluster.hi.w);
    for (var i = start; i < end; i = i + 1u) {
      if (intersectQuad(i, ro, rd, tMax) > 0.0) {
        return true;
      }
    }
  }
  for (var i = 0u; i < uni.shapeCount; i = i + 1u) {
    if (intersectGlassShape(i, ro, rd, tMax) > 0.0) {
      return true;
    }
  }
  return hasMesh() && traceMeshOccluded(ro, rd, tMax);
}

/**
 * Segment occlusion between two points on a closed scene's interior surfaces.
 * The room is convex, so such a segment never reaches a wall — and the walls
 * are the last cluster, so stopping at `occluderClusterCount` drops them. An
 * open scene sets that count to every cluster. A straight connection through a
 * dielectric is not a valid shadow path, so glass shapes still block here;
 * their transmitted light comes from BSDF sampling instead.
 */
fn traceOccluded(ro: vec3f, rd: vec3f, tMax: f32) -> bool {
  return traceOccludedClusters(ro, rd, tMax, uni.occluderClusterCount);
}

/**
 * Sun shadow ray: it ends outside the scene, not on one of its surfaces, so
 * the closed-room shortcut does not hold and every cluster is tested.
 */
fn traceSunOccluded(ro: vec3f, rd: vec3f) -> bool {
  return traceOccludedClusters(ro, rd, T_FAR, uni.clusterCount);
}

/** True when nothing blocks the segment between two surface points. */
fn mutuallyVisible(origin: vec3f, originNormal: vec3f, destination: vec3f) -> bool {
  let d = destination - origin;
  let dist = length(d);
  if (dist < 1e-5) {
    return true;
  }
  let dir = d / dist;
  return !traceOccluded(origin + originNormal * SURFACE_EPS, dir, dist - 2.0 * SURFACE_EPS);
}

// ---------------------------------------------------------------- sky and sun

/**
 * Radiance of an escaped ray. `skyHorizon.w` selects the model: 0 blends the
 * horizon colour to the zenith colour; 1 is the Preetham daylight model.
 * Mirrored by `skyRadiance` / `atmosphereRadiance` in `scene.ts` / `sky-model.ts`.
 */
fn skyRadiance(dir: vec3f) -> vec3f {
  if (uni.skyHorizon.w < 0.5) {
    return mix(uni.skyHorizon.xyz, uni.skyZenith.xyz, max(dir.y, 0.0));
  }
  return atmosphereRadiance(dir);
}

fn perez(coefficients: vec4f, e: f32, cosTheta: f32, gamma: f32) -> f32 {
  return (1.0 + coefficients.x * exp(coefficients.y / cosTheta))
    * (1.0 + coefficients.z * exp(coefficients.w * gamma) + e * cos(gamma) * cos(gamma));
}

fn atmosphereRadiance(dir: vec3f) -> vec3f {
  let cosTheta = max(dir.y, 0.01);
  let gamma = acos(clamp(dot(dir, uni.sunDirection.xyz), -1.0, 1.0));
  let luminance = uni.zenithXyY.z * perez(uni.perezLuminance, uni.perezE.x, cosTheta, gamma) / uni.zenithNorms.x;
  let x = uni.zenithXyY.x * perez(uni.perezX, uni.perezE.y, cosTheta, gamma) / uni.zenithNorms.y;
  let y = max(uni.zenithXyY.y * perez(uni.perezY, uni.perezE.z, cosTheta, gamma) / uni.zenithNorms.z, 1e-4);
  let bigX = x / y * luminance;
  let bigZ = (1.0 - x - y) / y * luminance;
  return max(vec3f(
    3.2406 * bigX - 1.5372 * luminance - 0.4986 * bigZ,
    -0.9689 * bigX + 1.8758 * luminance + 0.0415 * bigZ,
    0.0557 * bigX - 0.2040 * luminance + 1.0570 * bigZ,
  ), vec3f(0.0));
}

/** The sun as a camera sees it, at its true 0.53 degrees across. Never added to a scattered ray: `sunDiffuse` lights the scene. */
const SUN_COS_RADIUS: f32 = 0.9999893;
const SUN_SOLID_ANGLE: f32 = 6.72e-5;
const SUN_DISC_MAX: f32 = 30000.0;
/** Radial falloff (1 - (r/R)^2)^P: the disc fades into the sky instead of ending on a hard edge. Mirrored by `sunDiscProfile` in `tone.ts`. */
const SUN_DISC_PROFILE_POWER: f32 = 6.0;

fn primarySkyRadiance(dir: vec3f) -> vec3f {
  var radiance = skyRadiance(dir);
  let cosine = dot(dir, uni.sunDirection.xyz);
  if (cosine > SUN_COS_RADIUS) {
    let outward = (1.0 - cosine) / (1.0 - SUN_COS_RADIUS);
    let profile = pow(1.0 - outward, SUN_DISC_PROFILE_POWER);
    radiance += min(uni.sunIrradiance.xyz / SUN_SOLID_ANGLE, vec3f(SUN_DISC_MAX)) * profile;
  }
  return radiance;
}

fn skyIsLit() -> bool {
  if (uni.skyHorizon.w > 0.5) {
    return uni.zenithXyY.z > 0.0;
  }
  return maxComponent(uni.skyHorizon.xyz) > 0.0 || maxComponent(uni.skyZenith.xyz) > 0.0;
}

/** Pass `albedo = vec3f(1)` for the demodulated form. */
fn sunDiffuse(pos: vec3f, n: vec3f, albedo: vec3f) -> vec3f {
  let cosine = dot(n, uni.sunDirection.xyz);
  if (cosine <= 0.0 || maxComponent(uni.sunIrradiance.xyz) <= 0.0) {
    return vec3f(0.0);
  }
  if (traceSunOccluded(pos + n * SURFACE_EPS, uni.sunDirection.xyz)) {
    return vec3f(0.0);
  }
  return albedo * uni.sunIrradiance.xyz * (cosine * INV_PI);
}

// ---------------------------------------------------------------- lights

struct LightSample {
  pos: vec3f,
  normal: vec3f,
  emission: vec3f,
  pdfArea: f32,
  quadIndex: u32,
}

/**
 * First light whose inclusive CDF exceeds `u`, by binary search — the CDF is
 * non-decreasing, so this picks exactly what a scan from the front would. The
 * grid variant has thirty emitters and every next-event estimate calls this,
 * which made the scan's average depth the cost that mattered.
 */
fn pickLight(u: f32) -> u32 {
  var lo = 0u;
  var hi = uni.lightCount - 1u;
  while (lo < hi) {
    let mid = (lo + hi) / 2u;
    if (u < lights[mid].cdf) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  return lo;
}

fn sampleLight(u0: f32, u1: f32, u2: f32) -> LightSample {
  var s: LightSample;
  let light = lights[pickLight(u0)];
  let q = quads[light.quadIndex];
  s.pos = q.origin.xyz + q.u.xyz * u1 + q.v.xyz * u2;
  s.normal = q.normal.xyz;
  s.emission = q.emission.xyz;
  s.quadIndex = light.quadIndex;
  s.pdfArea = safeDiv(light.selectPdf, q.origin.w);
  return s;
}

/**
 * Unshadowed reflected radiance from a point on an emissive quad. Passing
 * `albedo = vec3f(1)` yields the albedo-demodulated form the shading pass
 * stores for the denoiser.
 */
fn directContribution(
  x: vec3f,
  n: vec3f,
  albedo: vec3f,
  lightPos: vec3f,
  lightQuad: u32,
) -> vec3f {
  let q = quads[lightQuad];
  let d = lightPos - x;
  let dist2 = max(dot(d, d), 1e-9);
  let wi = d * inverseSqrt(dist2);
  let cosX = dot(n, wi);
  let cosL = dot(q.normal.xyz, -wi);
  if (cosX <= 0.0 || cosL <= 0.0) {
    return vec3f(0.0);
  }
  return albedo * INV_PI * q.emission.xyz * (cosX * cosL / dist2);
}

/** RIS target function for direct lighting: visibility is deferred to shading. */
fn diTargetPdf(x: vec3f, n: vec3f, albedo: vec3f, lightPos: vec3f, lightQuad: u32) -> f32 {
  return luminance(directContribution(x, n, albedo, lightPos, lightQuad));
}

/**
 * Whether `diTargetPdf` would be positive, without evaluating it. The 1/Z loops
 * only ask which contributors could have produced the surviving sample, and
 * everything the full form adds on top of the two cosines — the inverse square
 * root, the distance, `INV_PI` — is a strictly positive factor that cannot
 * change the answer. The unnormalised `d` therefore settles both signs.
 */
fn diSupported(x: vec3f, n: vec3f, albedo: vec3f, lightPos: vec3f, lightQuad: u32) -> bool {
  let q = quads[lightQuad];
  let d = lightPos - x;
  return dot(n, d) > 0.0
    && dot(q.normal.xyz, -d) > 0.0
    && luminance(albedo * q.emission.xyz) > 0.0;
}

/** Reflected radiance towards the visible point for a stored GI sample. */
fn giContribution(x: vec3f, n: vec3f, albedo: vec3f, r: GiReservoir) -> vec3f {
  let d = r.samplePos.xyz - x;
  let dist2 = max(dot(d, d), 1e-9);
  let wi = d * inverseSqrt(dist2);
  let cosX = dot(n, wi);
  let cosY = dot(r.sampleNormal.xyz, -wi);
  if (cosX <= 0.0 || cosY <= 0.0) {
    return vec3f(0.0);
  }
  return albedo * INV_PI * r.radiance.xyz * cosX;
}

fn giTargetPdf(x: vec3f, n: vec3f, albedo: vec3f, r: GiReservoir) -> f32 {
  return luminance(giContribution(x, n, albedo, r));
}

/** See `diSupported`; the same reduction, for a stored GI sample. */
fn giSupported(x: vec3f, n: vec3f, albedo: vec3f, r: GiReservoir) -> bool {
  let d = r.samplePos.xyz - x;
  return dot(n, d) > 0.0
    && dot(r.sampleNormal.xyz, -d) > 0.0
    && luminance(albedo * r.radiance.xyz) > 0.0;
}

/** Widest measure change a reused sample may carry before it is rejected. */
const MAX_RECONNECTION_JACOBIAN: f32 = 10.0;

/**
 * Reconnection Jacobian for moving a stored sample point from the visible
 * point `fromX` to `toX`: the solid-angle measure at the shading point changes
 * while the sample stays put. Returns 0 for a shift too distorted to reuse —
 * the ratio diverges where `toX` nearly touches the sample, so clamping instead
 * of rejecting would admit that sample at the clamp factor and blow out every
 * concave contact region.
 */
fn reconnectionJacobian(fromX: vec3f, toX: vec3f, samplePos: vec3f, sampleNormal: vec3f) -> f32 {
  let dFrom = fromX - samplePos;
  let dTo = toX - samplePos;
  let d2From = max(dot(dFrom, dFrom), 1e-9);
  let d2To = max(dot(dTo, dTo), 1e-9);
  let cosFrom = abs(dot(sampleNormal, dFrom * inverseSqrt(d2From)));
  let cosTo = abs(dot(sampleNormal, dTo * inverseSqrt(d2To)));
  if (cosFrom <= 1e-6) {
    return 0.0;
  }
  let jacobian = (cosTo * d2From) / (cosFrom * d2To);
  if (jacobian < 1.0 / MAX_RECONNECTION_JACOBIAN || jacobian > MAX_RECONNECTION_JACOBIAN) {
    return 0.0;
  }
  return jacobian;
}

// ---------------------------------------------------------------- path tracing

/** One next-event-estimation sample of direct lighting at a surface point. */
fn nextEventEstimation(pos: vec3f, n: vec3f, albedo: vec3f) -> vec3f {
  if (uni.lightCount == 0u) {
    return vec3f(0.0);
  }
  let ls = sampleLight(rand(), rand(), rand());
  if (ls.pdfArea <= 0.0) {
    return vec3f(0.0);
  }
  let d = ls.pos - pos;
  let dist2 = max(dot(d, d), 1e-9);
  let dist = sqrt(dist2);
  let wi = d / dist;
  let cosX = dot(n, wi);
  let cosL = dot(ls.normal, -wi);
  if (cosX <= 0.0 || cosL <= 0.0) {
    return vec3f(0.0);
  }
  if (traceOccluded(pos + n * SURFACE_EPS, wi, dist - 2.0 * SURFACE_EPS)) {
    return vec3f(0.0);
  }
  return albedo * INV_PI * ls.emission * (cosX * cosL / dist2) / ls.pdfArea;
}

fn fresnelReflectance(cosIncident: f32, eta: f32) -> f32 {
  let transmittedSinSquared = eta * eta * max(0.0, 1.0 - cosIncident * cosIncident);
  if (transmittedSinSquared >= 1.0) {
    return 1.0;
  }
  let cosTransmitted = sqrt(1.0 - transmittedSinSquared);
  let parallel = (cosIncident - eta * cosTransmitted) / (cosIncident + eta * cosTransmitted);
  let perpendicular = (eta * cosIncident - cosTransmitted) / (eta * cosIncident + cosTransmitted);
  return 0.5 * (parallel * parallel + perpendicular * perpendicular);
}

fn glassScatterDirection(
  incoming: vec3f,
  normal: vec3f,
  eta: f32,
  reflected: bool,
) -> vec3f {
  return select(refract(incoming, normal, eta), reflect(incoming, normal), reflected);
}

/**
 * The last allowed diffuse vertex still sends one ray to see whether it
 * escapes; a finite-surface hit there ends the path.
 */
fn tracePath(
  startPos: vec3f,
  startNormal: vec3f,
  startAlbedo: vec3f,
  startMaterialIndex: u32,
  startFrontFace: bool,
  startIncoming: vec3f,
  maxBounces: u32,
  lightSampling: bool,
) -> vec3f {
  var radiance = vec3f(0.0);
  var throughput = vec3f(1.0);
  var pos = startPos;
  var normal = startNormal;
  var albedo = startAlbedo;
  var materialIndex = startMaterialIndex;
  var frontFace = startFrontFace;
  var incoming = startIncoming;
  var diffuseBounces = 0u;
  var escapeOnly = false;
  let maxSteps = maxBounces + max(4u, uni.shapeCount * 4u);

  for (var step = 0u; step < maxSteps; step = step + 1u) {
    var dir = vec3f(0.0);
    let deltaScatter = materialIndex > 0u;
    if (deltaScatter) {
      let shape = glassShapes[materialIndex - 1u];
      let ior = shape.tintIor.w;
      let eta = select(ior, 1.0 / ior, frontFace);
      let cosTheta = min(dot(-incoming, normal), 1.0);
      let sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
      let totalInternalReflection = eta * sinTheta > 1.0;
      let reflected = totalInternalReflection || rand() < fresnelReflectance(cosTheta, eta);
      dir = glassScatterDirection(incoming, normal, eta, reflected);
      if (!reflected) {
        throughput *= eta * eta;
        if (!frontFace) {
          throughput *= albedo;
        }
      }
    } else {
      if (lightSampling) {
        radiance += throughput * nextEventEstimation(pos, normal, albedo);
      }
      radiance += throughput * sunDiffuse(pos, normal, albedo);
      diffuseBounces += 1u;
      escapeOnly = diffuseBounces >= maxBounces;
      if (escapeOnly && !skyIsLit()) {
        break;
      }
      throughput *= albedo;
      if (!escapeOnly && diffuseBounces >= 2u) {
        let survival = clamp(maxComponent(throughput), 0.05, 1.0);
        if (rand() > survival) {
          break;
        }
        throughput /= survival;
      }
      dir = cosineSampleHemisphere(normal, rand(), rand());
    }

    let hit = traceScene(pos + dir * SURFACE_EPS, dir);
    if (!hit.hit) {
      radiance += throughput * skyRadiance(dir);
      break;
    }
    if (escapeOnly) {
      break;
    }
    if (deltaScatter && maxComponent(hit.emission) > 0.0) {
      if (lightSampling) {
        radiance += throughput * hit.emission;
      }
      break;
    }
    pos = hit.pos;
    normal = hit.normal;
    albedo = hit.albedo;
    materialIndex = hit.materialIndex;
    frontFace = hit.frontFace;
    incoming = dir;
  }
  return radiance;
}

fn pathRadiance(
  startPos: vec3f,
  startNormal: vec3f,
  startAlbedo: vec3f,
  startMaterialIndex: u32,
  startFrontFace: bool,
  startIncoming: vec3f,
  maxBounces: u32,
) -> vec3f {
  return tracePath(
    startPos, startNormal, startAlbedo, startMaterialIndex, startFrontFace,
    startIncoming, maxBounces, true,
  );
}

fn skySunRadiance(
  startPos: vec3f,
  startNormal: vec3f,
  startAlbedo: vec3f,
  startMaterialIndex: u32,
  startFrontFace: bool,
  startIncoming: vec3f,
  maxBounces: u32,
) -> vec3f {
  return tracePath(
    startPos, startNormal, startAlbedo, startMaterialIndex, startFrontFace,
    startIncoming, maxBounces, false,
  );
}
