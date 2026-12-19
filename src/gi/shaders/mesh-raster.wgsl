// Mesh primary visibility; `traceScenePrimaryRastered` resolves the written triangle.

/** Reverse-Z with an infinite far plane: depth is NEAR / view depth. */
const NEAR: f32 = 1e-4;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) triangle: u32,
  @location(1) @interpolate(flat) instance: u32,
}

/** `instance` is the world instance this draw places, from the instance-rate vertex buffer. */
@vertex
fn vs(@builtin(vertex_index) vertexIndex: u32, @location(0) instance: u32) -> VertexOutput {
  var place: MeshPlacement;
  var triangle = vertexIndex / 3u;
  var headerIndex = uni.clusterCount;
  let instanced = meshIsInstanced();
  if (instanced) {
    place = loadMeshPlacement(instance);
    headerIndex = place.header;
    triangle = triangle + u32(clusters[headerIndex].hi.x);
  }
  let corner = vertexIndex % 3u;
  let vertices = loadMeshTriangle(triangle);
  let cam = uni.cam;
  var out: VertexOutput;
  out.triangle = triangle + 1u;
  out.instance = select(0u, instance + 1u, instanced);
  // One-sided for primary rays, as `intersectMeshTriangle` has it.
  // The triangle is in prototype space, so the eye is too.
  var eye = cam.pos.xyz;
  if (instanced) {
    eye = meshLocalPoint(place, eye);
  }
  let facing = dot(
    cross(vertices.p1 - vertices.p0, vertices.p2 - vertices.p0),
    vertices.p0 - eye,
  );
  if (facing > 0.0 && meshOneSidedForPrimary(headerIndex, vertices.material)) {
    out.position = vec4f(0.0, 0.0, 0.0, 1.0);
    return out;
  }
  var point = vertices.p0;
  if (corner == 1u) {
    point = vertices.p1;
  } else if (corner == 2u) {
    point = vertices.p2;
  }
  if (instanced) {
    point = meshWorldPoint(place, point);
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
fn fs(in: VertexOutput) -> @location(0) vec2u {
  var ro = uni.cam.pos.xyz;
  var rd = primaryRayDir(uni.cam, pixelNdc(vec2u(in.position.xy)));
  var headerIndex = uni.clusterCount;
  if (in.instance != 0u) {
    let place = loadMeshPlacement(in.instance - 1u);
    headerIndex = place.header;
    ro = meshLocalPoint(place, ro);
    rd = meshLocalDirection(place, rd);
  }
  if (!meshPrimaryOpaque(headerIndex, in.triangle - 1u, ro, rd)) {
    discard;
  }
  return vec2u(in.triangle, in.instance);
}
