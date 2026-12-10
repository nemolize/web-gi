import { vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import { buildMeshScene, meshSceneFitsDevice } from "@/gi/scene";

import { normalsByAngle } from "./mesh-normals";
import type { Placement, SoupTriangle } from "./plateau-city";
import { placePoint } from "./plateau-city";

export type Rgb = readonly [number, number, number];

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

export const buildPlateauSceneMesh = (
  slots: MaterialSlots,
  placement: Placement,
  layers: readonly Layer[],
  wallSmoothing: WallSmoothing | undefined,
): SceneMesh => {
  const positions = new Float32Array(layers.length * 9);
  const materialIds = new Uint32Array(layers.length);
  const smoothFaces: number[] = [];
  layers.forEach(({ material, triangle }, t) => {
    materialIds[t] = material;
    if (
      wallSmoothing !== undefined &&
      material === slots.wall &&
      wallSmoothing.includes(triangle)
    )
      smoothFaces.push(t);
    for (let corner = 0; corner < 3; corner++) {
      const [x, y, z] = placePoint(
        placement,
        triangle.corners[corner * 3] ?? 0,
        triangle.corners[corner * 3 + 1] ?? 0,
        triangle.corners[corner * 3 + 2] ?? 0,
      );
      positions.set([x, y, z], t * 9 + corner * 3);
    }
  });
  if (wallSmoothing !== undefined && smoothFaces.length === 0) {
    throw new Error("No building wall faces match the smoothing selection");
  }
  const sceneMesh = makeSceneMesh({
    positions,
    materialIds,
    ...(wallSmoothing === undefined
      ? {}
      : {
          normals: normalsByAngle(
            positions,
            smoothFaces,
            wallSmoothing.angleDegrees,
          ),
        }),
    materials: slots.albedos.map(([r, g, b]) => ({
      albedo: vec3(r, g, b),
      emission: vec3(0, 0, 0),
    })),
  });
  const MiB = 1024 * 1024;
  const limitError = meshSceneFitsDevice(buildMeshScene(sceneMesh), {
    maxStorageBufferBindingSize: 128 * MiB,
    maxBufferSize: 256 * MiB,
  });
  if (limitError !== null) throw new Error(limitError);
  return sceneMesh;
};
