// A textured material's `hi.w` is `(width - 1) | (height - 1) << 8 | flags << 16`
// and its `lo.w` the tile origin `x | y << 12`; `mesh-texture.ts` encodes both.
const MESH_TILE_SIDE_MASK: u32 = 255u;
const MESH_TILE_HEIGHT_SHIFT: u32 = 8u;
const MESH_TILE_TEXTURED: u32 = 0x10000u;
const MESH_TILE_MASKED: u32 = 0x20000u;
const MESH_TILE_ORIGIN_MASK: u32 = 4095u;
const MESH_TILE_ORIGIN_SHIFT: u32 = 12u;
// Mirrors `MESH_ALPHA_OPAQUE` in `mesh-texture.ts`.
const MESH_ALPHA_OPAQUE: u32 = 128u;

// Packed three bytes to a float, so no lane holds a NaN pattern.
fn meshAtlasByte(base: u32, offset: u32) -> u32 {
  let lane = offset / 3u;
  let record = clusters[base + (lane >> 3u)];
  let slot = lane & 7u;
  let value = select(record.hi[slot & 3u], record.lo[slot & 3u], slot < 4u);
  return (u32(value) >> ((offset % 3u) * 8u)) & 255u;
}

// The four texels a bilinear lookup blends, as atlas byte offsets, and the
// blend weights. Repeat wrap stays inside the tile, so a neighbour tile never
// bleeds in; V up as in OBJ. Mirrors `sampleMeshTexelBilinear`.
struct MeshTexelTaps {
  o00: u32,
  o10: u32,
  o01: u32,
  o11: u32,
  weight: vec2f,
}

fn meshTexelTaps(headerRecord: Cluster, material: Cluster, uv: vec2f) -> MeshTexelTaps {
  let origin = u32(material.lo.w);
  let shape = u32(material.hi.w);
  let size = vec2i(
    i32((shape & MESH_TILE_SIDE_MASK) + 1u),
    i32(((shape >> MESH_TILE_HEIGHT_SHIFT) & MESH_TILE_SIDE_MASK) + 1u),
  );
  // Texel centres sit at half-integers, so a lookup at a centre reads one texel.
  let p = fract(vec2f(uv.x, 1.0 - uv.y)) * vec2f(size) - vec2f(0.5);
  let base = floor(p);
  let i0 = (vec2i(base) + size) % size;
  let i1 = (i0 + vec2i(1)) % size;
  let originX = origin & MESH_TILE_ORIGIN_MASK;
  let originY = origin >> MESH_TILE_ORIGIN_SHIFT;
  let stride = u32(headerRecord.hi.z);
  var taps: MeshTexelTaps;
  taps.o00 = ((originY + u32(i0.y)) * stride + originX + u32(i0.x)) * 4u;
  taps.o10 = ((originY + u32(i0.y)) * stride + originX + u32(i1.x)) * 4u;
  taps.o01 = ((originY + u32(i1.y)) * stride + originX + u32(i0.x)) * 4u;
  taps.o11 = ((originY + u32(i1.y)) * stride + originX + u32(i1.x)) * 4u;
  taps.weight = p - base;
  return taps;
}

// A textured mesh's `meshShading` row is three oct normals, then three UVs.
const MESH_SHADING_UV_OFFSET: u32 = 3u;

fn meshTriangleUv(headerRecord: Cluster, tri: u32, b1: f32, b2: f32) -> vec2f {
  let row = meshShadingBase(headerRecord, tri) + MESH_SHADING_UV_OFFSET;
  return meshShading[row] * (1.0 - b1 - b2) + meshShading[row + 1u] * b1 + meshShading[row + 2u] * b2;
}

// Alpha is blended as 0..255 and not rounded, so the cutout edge follows the
// filtered value; traversal, shadow rays and shading all decide it here.
fn meshOpaqueAt(headerIndex: u32, tri: u32, materialId: u32, b1: f32, b2: f32) -> bool {
  let headerRecord = clusters[headerIndex];
  let material = clusters[u32(headerRecord.lo.z) + materialId];
  if ((u32(material.hi.w) & MESH_TILE_MASKED) == 0u) {
    return true;
  }
  let taps = meshTexelTaps(headerRecord, material, meshTriangleUv(headerRecord, tri, b1, b2));
  let base = u32(headerRecord.hi.y);
  let alpha = mix(
    mix(f32(meshAtlasByte(base, taps.o00 + 3u)), f32(meshAtlasByte(base, taps.o10 + 3u)), taps.weight.x),
    mix(f32(meshAtlasByte(base, taps.o01 + 3u)), f32(meshAtlasByte(base, taps.o11 + 3u)), taps.weight.x),
    taps.weight.y,
  );
  return alpha >= f32(MESH_ALPHA_OPAQUE);
}

fn meshTexelLinear(base: u32, offset: u32) -> vec3f {
  return srgbToLinear(vec3f(
    f32(meshAtlasByte(base, offset)),
    f32(meshAtlasByte(base, offset + 1u)),
    f32(meshAtlasByte(base, offset + 2u)),
  ) / 255.0);
}

// Blends in linear light, so a black and a white texel meet at linear 0.5.
fn meshTexturedAlbedo(headerRecord: Cluster, tri: u32, material: Cluster, b1: f32, b2: f32) -> vec3f {
  let taps = meshTexelTaps(headerRecord, material, meshTriangleUv(headerRecord, tri, b1, b2));
  let base = u32(headerRecord.hi.y);
  return mix(
    mix(meshTexelLinear(base, taps.o00), meshTexelLinear(base, taps.o10), taps.weight.x),
    mix(meshTexelLinear(base, taps.o01), meshTexelLinear(base, taps.o11), taps.weight.x),
    taps.weight.y,
  );
}
