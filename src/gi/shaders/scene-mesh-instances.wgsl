// An instance is two `clusters` records: the first holds rotation rows 0 and 1 (`lo.xyz`,
// `hi.xyz`) with translation x and y in their `w`; the second row 2 and translation z,
// then scale, the prototype's header record, the instance's first surface id and the
// packed surface index of its first emitter (`emitterBase`; its emitters sit in world space).
// The record at `uni.clusterCount` is the world header: first instance record, instance
// count, first top-level node, node count. A top-level node is `min.xyz, link, max.xyz,
// leaf` in preorder (`mesh-top-level.ts`).

fn meshIsInstanced() -> bool {
  return MESH_INSTANCED;
}

struct MeshPlacement {
  r0: vec3f,
  r1: vec3f,
  r2: vec3f,
  translation: vec3f,
  scale: f32,
  header: u32,
  surfaceBase: u32,
  emitterBase: u32,
}

fn loadMeshPlacement(instance: u32) -> MeshPlacement {
  let world = clusters[uni.clusterCount];
  let base = u32(world.lo.x) + instance * 2u;
  let a = clusters[base];
  let b = clusters[base + 1u];
  return MeshPlacement(
    a.lo.xyz, a.hi.xyz, b.lo.xyz,
    vec3f(a.lo.w, a.hi.w, b.lo.w),
    b.hi.x, u32(b.hi.y), u32(b.hi.z), u32(b.hi.w),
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

