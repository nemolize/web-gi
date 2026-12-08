export type CityVec3 = {
  readonly x: number;
  readonly y: number;
  readonly z: number;
};

export type CityMaterial = {
  readonly albedo: CityVec3;
  readonly emission: CityVec3;
};

/** Structurally the same as web-gi's `TriangleMesh`, minus its texture. */
export type CityMesh = {
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly materialIds: Uint32Array;
  readonly materials: readonly CityMaterial[];
};

export type CityOptions = {
  readonly cells?: number;
  readonly width?: number;
  /** Terrain extent along z, in world units; the sea is on the -z edge. */
  readonly depth?: number;
  readonly riverWidth?: number;
};

export type CityParams = {
  readonly seed: number;
  readonly options?: CityOptions;
};
