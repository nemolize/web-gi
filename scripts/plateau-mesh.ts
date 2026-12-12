import { cross, length, sub, vec3 } from "@/gi/math";
import type { MeshMaterial, SceneMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";

import { assertCityMeshFitsDevice } from "./city-mesh-budget";
import { normalsByAngle } from "./mesh-normals";
import type { Placement, SoupTriangle } from "./plateau-city";
import { placePoint } from "./plateau-city";

export type Rgb = readonly [number, number, number];

export const cityMaterial = ([r, g, b]: Rgb): MeshMaterial => ({
  albedo: vec3(r, g, b),
  emission: vec3(0, 0, 0),
});

export type MaterialSlots = {
  readonly albedos: readonly Rgb[];
  readonly ground: number;
  readonly road: number;
  readonly wall: number;
  readonly roof: number;
  readonly landmarkWall: number;
  readonly landmarkRoof: number;
  readonly bridge: number;
};

export type Layer = {
  readonly material: number;
  readonly triangle: SoupTriangle;
};

export type WallSmoothing = {
  readonly includes: (triangle: SoupTriangle) => boolean;
  readonly angleDegrees?: number;
};

const placeMeshCorner = (
  placement: Placement,
  x: number,
  y: number,
  z: number,
) => {
  const [px, py, pz] = placePoint(placement, x, y, z);
  return [Math.fround(px), Math.fround(py), Math.fround(pz)] as const;
};

export const survivesMeshStorage = (
  { corners: [ax, ay, az, bx, by, bz, cx, cy, cz] }: SoupTriangle,
  placement: Placement,
): boolean => {
  const a = vec3(...placeMeshCorner(placement, ax, ay, az));
  const b = vec3(...placeMeshCorner(placement, bx, by, bz));
  const c = vec3(...placeMeshCorner(placement, cx, cy, cz));
  return length(cross(sub(b, a), sub(c, a))) > 0;
};

export const buildCitySceneMesh = (
  materials: readonly MeshMaterial[],
  placement: Placement,
  layers: readonly Layer[],
  smoothing?: {
    readonly includes: (layer: Layer) => boolean;
    readonly angleDegrees?: number;
  },
): SceneMesh => {
  const positions = new Float32Array(layers.length * 9);
  const materialIds = new Uint32Array(layers.length);
  const smoothFaces: number[] = [];
  layers.forEach((layer, t) => {
    const { material, triangle } = layer;
    materialIds[t] = material;
    if (smoothing?.includes(layer)) smoothFaces.push(t);
    for (let corner = 0; corner < 3; corner++) {
      const position = placeMeshCorner(
        placement,
        triangle.corners[corner * 3] ?? 0,
        triangle.corners[corner * 3 + 1] ?? 0,
        triangle.corners[corner * 3 + 2] ?? 0,
      );
      positions.set(position, t * 9 + corner * 3);
    }
  });
  if (smoothing !== undefined && smoothFaces.length === 0) {
    throw new Error("No building wall faces match the smoothing selection");
  }
  const sceneMesh = makeSceneMesh({
    positions,
    materialIds,
    ...(smoothing === undefined
      ? {}
      : {
          normals: normalsByAngle(
            positions,
            smoothFaces,
            smoothing.angleDegrees,
          ),
        }),
    materials,
  });
  assertCityMeshFitsDevice(sceneMesh);
  return sceneMesh;
};

export const buildPlateauSceneMesh = (
  slots: MaterialSlots,
  placement: Placement,
  layers: readonly Layer[],
  wallSmoothing: WallSmoothing | undefined,
): SceneMesh =>
  buildCitySceneMesh(
    slots.albedos.map(cityMaterial),
    placement,
    layers,
    wallSmoothing === undefined
      ? undefined
      : {
          ...wallSmoothing,
          includes: ({ material, triangle }) =>
            material === slots.wall && wallSmoothing.includes(triangle),
        },
  );
