import type { CameraBasis, OrbitCamera } from "@web-gi/camera";
import type { Vec3 } from "@web-gi/camera/math";
import { add, dot, normalize, scale, sub, vec3 } from "@web-gi/camera/math";

export type { CameraBasis, OrbitCamera } from "@web-gi/camera";
export {
  cameraBasis,
  cameraPosition,
  dollyCamera,
  liftCamera,
  lookAroundCamera,
  MAX_PITCH,
  MAX_RADIUS,
  MIN_RADIUS,
  moveCamera,
  orbitCamera,
  panCamera,
} from "@web-gi/camera";

/**
 * Framing matches the canonical Cornell box: the eye sits outside the room and
 * the near wall is cut away by primary-ray back-face culling. The narrow field
 * of view keeps the frame inside the room's silhouette on a wide viewport.
 */
export const DEFAULT_CAMERA: OrbitCamera = {
  target: vec3(0.5, 0.5, 0.5),
  radius: 1.5,
  yaw: 0,
  pitch: 0,
  fovY: (29 * Math.PI) / 180,
};

/** Mirrors `primaryRayDir` in common.wgsl. `ndc` is y-up, in [-1, 1]. */
export const primaryRayDirection = (
  basis: CameraBasis,
  ndcX: number,
  ndcY: number,
): Vec3 =>
  normalize(
    add(
      basis.forward,
      add(
        scale(basis.right, ndcX * basis.tanHalfFov * basis.aspect),
        scale(basis.up, ndcY * basis.tanHalfFov),
      ),
    ),
  );

export type Projection = {
  readonly u: number;
  readonly v: number;
  readonly inFrustum: boolean;
};

/** Mirrors `projectToUv` in common.wgsl. Returns top-left-origin screen UV. */
export const projectToUv = (basis: CameraBasis, point: Vec3): Projection => {
  const d = sub(point, basis.pos);
  const z = dot(d, basis.forward);
  if (z <= 1e-4) return { u: 0, v: 0, inFrustum: false };
  const x = dot(d, basis.right) / (z * basis.tanHalfFov * basis.aspect);
  const y = dot(d, basis.up) / (z * basis.tanHalfFov);
  return {
    u: x * 0.5 + 0.5,
    v: 0.5 - y * 0.5,
    inFrustum: Math.abs(x) <= 1 && Math.abs(y) <= 1,
  };
};
