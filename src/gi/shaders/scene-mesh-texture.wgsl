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

// Nearest texel, repeat wrap, V up as in OBJ; mirrors `sampleMeshTexel`.
fn meshTexelOffset(headerRecord: Cluster, material: Cluster, uv: vec2f) -> u32 {
  let origin = u32(material.lo.w);
  let shape = u32(material.hi.w);
  let width = (shape & MESH_TILE_SIDE_MASK) + 1u;
  let height = ((shape >> MESH_TILE_HEIGHT_SHIFT) & MESH_TILE_SIDE_MASK) + 1u;
  let x = (origin & MESH_TILE_ORIGIN_MASK) + min(u32(fract(uv.x) * f32(width)), width - 1u);
  let y = (origin >> MESH_TILE_ORIGIN_SHIFT)
    + min(u32(fract(1.0 - uv.y) * f32(height)), height - 1u);
  return (y * u32(headerRecord.hi.z) + x) * 4u;
}

// A textured mesh's `meshShading` row is three oct normals, then three UVs.
const MESH_SHADING_UV_OFFSET: u32 = 3u;

fn meshTriangleUv(headerRecord: Cluster, tri: u32, b1: f32, b2: f32) -> vec2f {
  let row = meshShadingBase(headerRecord.lo, tri) + MESH_SHADING_UV_OFFSET;
  return meshShading[row] * (1.0 - b1 - b2) + meshShading[row + 1u] * b1 + meshShading[row + 2u] * b2;
}

fn meshOpaqueAt(tri: u32, materialId: u32, b1: f32, b2: f32) -> bool {
  let headerRecord = clusters[uni.clusterCount];
  let material = clusters[u32(headerRecord.lo.z) + materialId];
  if ((u32(material.hi.w) & MESH_TILE_MASKED) == 0u) {
    return true;
  }
  let offset = meshTexelOffset(headerRecord, material, meshTriangleUv(headerRecord, tri, b1, b2));
  return meshAtlasByte(u32(headerRecord.hi.y), offset + 3u) >= MESH_ALPHA_OPAQUE;
}

fn meshTexturedAlbedo(tri: u32, material: Cluster, b1: f32, b2: f32) -> vec3f {
  let headerRecord = clusters[uni.clusterCount];
  let offset = meshTexelOffset(headerRecord, material, meshTriangleUv(headerRecord, tri, b1, b2));
  let base = u32(headerRecord.hi.y);
  let texel = vec3f(
    f32(meshAtlasByte(base, offset)),
    f32(meshAtlasByte(base, offset + 1u)),
    f32(meshAtlasByte(base, offset + 2u)),
  ) / 255.0;
  return srgbToLinear(texel);
}
