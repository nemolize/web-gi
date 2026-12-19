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
  let vertices = loadMeshTriangle(triangle);
  let cam = uni.cam;
  var out: VertexOutput;
  out.triangle = triangle + 1u;
  // One-sided for primary rays, as `intersectMeshTriangle` has it.
  let facing = dot(
    cross(vertices.p1 - vertices.p0, vertices.p2 - vertices.p0),
    vertices.p0 - cam.pos.xyz,
  );
  if (facing > 0.0 && meshOneSidedForPrimary(vertices.material)) {
    out.position = vec4f(0.0, 0.0, 0.0, 1.0);
    return out;
  }
  var point = vertices.p0;
  if (corner == 1u) {
    point = vertices.p1;
  } else if (corner == 2u) {
    point = vertices.p2;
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
