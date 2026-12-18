/** Mirrors `MESH_ID_BASE` in `shaders/scene-mesh.wgsl`; a test pins the two equal. */
export const MESH_ID_BASE = 0x20000000;
/** Mirrors `DIFFUSE_SPHERE_ID_BASE` in `shaders/scene.wgsl`; a test pins the two equal. */
export const DIFFUSE_SPHERE_ID_BASE = 0x40000000;
export const MESH_SURFACE_CAPACITY = DIFFUSE_SPHERE_ID_BASE - MESH_ID_BASE;

export const assertSurfaceRange = (base: number, count: number): void => {
  if (
    !Number.isSafeInteger(base) ||
    !Number.isSafeInteger(count) ||
    base < 0 ||
    count < 0 ||
    base + count > MESH_SURFACE_CAPACITY
  ) {
    throw new RangeError(
      `Mesh surface ids ${base}..${base + count} do not fit the ${MESH_SURFACE_CAPACITY} ids below the sphere base`,
    );
  }
};

export const meshSurfaceId = (base: number, localTriangle: number): number => {
  if (!Number.isSafeInteger(localTriangle) || localTriangle < 0) {
    throw new RangeError(`Local triangle ${localTriangle} is not an index`);
  }
  assertSurfaceRange(base, localTriangle + 1);
  return MESH_ID_BASE + base + localTriangle;
};
