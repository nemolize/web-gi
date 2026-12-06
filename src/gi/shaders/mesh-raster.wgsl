// Mesh primary visibility; `traceScenePrimaryRastered` resolves the written triangle.

/** Reverse-Z with an infinite far plane: depth is NEAR / view depth. */
const NEAR: f32 = 1e-4;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) triangle: u32,
}

@vertex
fn vs(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  let triangle = vertexIndex / 3u;
  let corner = vertexIndex % 3u;
  let record = u32(clusters[uni.clusterCount].lo.y) + triangle * 2u;
  let first = clusters[record];
  let second = clusters[record + 1u];
  let cam = uni.cam;
  var out: VertexOutput;
  out.triangle = triangle + 1u;
  // One-sided for primary rays, as `intersectMeshTriangle` has it.
  let facing = dot(
    cross(first.hi.xyz - first.lo.xyz, second.lo.xyz - first.lo.xyz),
    first.lo.xyz - cam.pos.xyz,
  );
  if (first.lo.w < 0.0 && facing > 0.0) {
    out.position = vec4f(0.0, 0.0, 0.0, 1.0);
    return out;
  }
  var point = first.lo.xyz;
  if (corner == 1u) {
    point = first.hi.xyz;
  } else if (corner == 2u) {
    point = second.lo.xyz;
  }
  let offset = point - cam.pos.xyz;
  let tanHalfFov = camTanHalfFov(cam);
  out.position = vec4f(
    dot(offset, cam.right.xyz) / (tanHalfFov * camAspect(cam)),
    dot(offset, cam.up.xyz) / tanHalfFov,
    NEAR,
    dot(offset, cam.forward.xyz),
  );
  return out;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) u32 {
  let rd = primaryRayDir(uni.cam, pixelNdc(vec2u(in.position.xy)));
  if (!meshPrimaryOpaque(in.triangle - 1u, uni.cam.pos.xyz, rd)) {
    discard;
  }
  return in.triangle;
}
