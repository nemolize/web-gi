import type { Vec3 } from "@/gi/math";
import { add, clamp, cross, dot, normalize, scale, sub, vec3 } from "@/gi/math";
import type { SelectableScene } from "@/gi/scene";

/**
 * Orbit camera with a pannable target.
 */
export type OrbitCamera = {
  readonly target: Vec3;
  readonly radius: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fovY: number;
};

/** Orthonormal camera frame, laid out the way the shaders consume it. */
export type CameraBasis = {
  readonly pos: Vec3;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly tanHalfFov: number;
  readonly aspect: number;
};

/** Chosen empirically, no fixed source: far beyond any scene (about 2 units wide). */
export const MAX_EXTENT = 1e6;
export const MAX_PITCH = (75 * Math.PI) / 180;

const WORLD_UP: Vec3 = vec3(0, 1, 0);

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

const LONDON_CAMERA: OrbitCamera = {
  target: vec3(0.53, 0.3, 0.52),
  radius: 2.65,
  yaw: (-130 * Math.PI) / 180,
  pitch: (29 * Math.PI) / 180,
  fovY: (41 * Math.PI) / 180,
};

const NEW_YORK_CAMERA: OrbitCamera = {
  target: vec3(0.5, 0.4, 0.5),
  radius: 3.05,
  yaw: (28 * Math.PI) / 180,
  pitch: (53 * Math.PI) / 180,
  fovY: (48 * Math.PI) / 180,
};

const SAN_FRANCISCO_CAMERA: OrbitCamera = {
  target: vec3(0.5, 0.3, 0.1),
  radius: 2.8,
  yaw: (132 * Math.PI) / 180,
  pitch: (26 * Math.PI) / 180,
  fovY: (44 * Math.PI) / 180,
};

const CHICAGO_CAMERA: OrbitCamera = {
  target: vec3(0.5, 0.3, 0.5),
  radius: 3.5,
  yaw: (68 * Math.PI) / 180,
  pitch: (27 * Math.PI) / 180,
  fovY: (46 * Math.PI) / 180,
};

const BERLIN_CAMERA: OrbitCamera = {
  target: vec3(0.6, 0.3, 0.52),
  radius: 1.6,
  yaw: (-68 * Math.PI) / 180,
  pitch: (17 * Math.PI) / 180,
  fovY: (46 * Math.PI) / 180,
};

const FESTIVAL_SHRINE_CAMERA: OrbitCamera = {
  target: vec3(0, 0.1, -1),
  radius: 8.5,
  yaw: 0,
  pitch: (19.5 * Math.PI) / 180,
  fovY: (62 * Math.PI) / 180,
};

export const cameraForScene = (scene: SelectableScene): OrbitCamera => {
  switch (scene) {
    case "london":
      return LONDON_CAMERA;
    case "newYork":
      return NEW_YORK_CAMERA;
    case "sanFrancisco":
      return SAN_FRANCISCO_CAMERA;
    case "chicago":
      return CHICAGO_CAMERA;
    case "berlin":
      return BERLIN_CAMERA;
    case "festivalShrine":
      return FESTIVAL_SHRINE_CAMERA;
    default:
      return DEFAULT_CAMERA;
  }
};

export const cameraPosition = (camera: OrbitCamera): Vec3 => {
  const cosPitch = Math.cos(camera.pitch);
  return add(
    camera.target,
    scale(
      vec3(
        Math.sin(camera.yaw) * cosPitch,
        Math.sin(camera.pitch),
        Math.cos(camera.yaw) * cosPitch,
      ),
      camera.radius,
    ),
  );
};

/**
 * `fovY` frames the room on a viewport at least as wide as it is tall. Below
 * that, the horizontal half-extent (`tanHalfFov * aspect`) keeps shrinking with
 * the aspect ratio, which crops a phone's portrait view down to a patch of the
 * back wall. Widening the vertical field of view instead holds the horizontal
 * extent at its square-viewport value.
 */
const resolveTanHalfFov = (camera: OrbitCamera, aspect: number): number => {
  const tanHalf = Math.tan(camera.fovY / 2);
  return Number.isFinite(aspect) && aspect > 0 && aspect < 1
    ? tanHalf / aspect
    : tanHalf;
};

export const cameraBasis = (
  camera: OrbitCamera,
  aspect: number,
): CameraBasis => {
  const pos = cameraPosition(camera);
  const forward = normalize(sub(camera.target, pos));
  const right = normalize(cross(forward, WORLD_UP));
  const up = cross(right, forward);
  return {
    pos,
    forward,
    right,
    up,
    tanHalfFov: resolveTanHalfFov(camera, aspect),
    aspect,
  };
};

export const orbitCamera = (
  camera: OrbitCamera,
  deltaYaw: number,
  deltaPitch: number,
): OrbitCamera => ({
  ...camera,
  yaw: camera.yaw + deltaYaw,
  pitch: clamp(camera.pitch + deltaPitch, -MAX_PITCH, MAX_PITCH),
});

export const lookAroundCamera = (
  camera: OrbitCamera,
  deltaYaw: number,
  deltaPitch: number,
): OrbitCamera => {
  const eye = cameraPosition(camera);
  const turned = orbitCamera(camera, deltaYaw, deltaPitch);
  const offset = sub(cameraPosition(turned), turned.target);
  return { ...turned, target: sub(eye, offset) };
};

const withinExtent = (point: Vec3): boolean =>
  Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) <=
  MAX_EXTENT;

export const travelCamera = (
  camera: OrbitCamera,
  factor: number,
): OrbitCamera => {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return camera;
  const moved = moveCamera(camera, -camera.radius * Math.log(factor), 0);
  return withinExtent(moved.target) && withinExtent(cameraPosition(moved))
    ? moved
    : camera;
};

/** Chosen empirically, no fixed source. */
export const MIN_ZOOM_FOV_Y = (1 * Math.PI) / 180;
export const MAX_ZOOM_FOV_Y = (120 * Math.PI) / 180;

export const zoomCamera = (
  camera: OrbitCamera,
  extentScale: number,
): OrbitCamera => {
  if (!Number.isFinite(extentScale) || extentScale <= 0 || extentScale === 1)
    return camera;
  const fovY = clamp(
    2 * Math.atan(Math.tan(camera.fovY / 2) * extentScale),
    MIN_ZOOM_FOV_Y,
    MAX_ZOOM_FOV_Y,
  );
  return { ...camera, fovY };
};

export const zoomTurnScale = (camera: OrbitCamera, sceneFovY: number): number =>
  Math.min(1, Math.tan(camera.fovY / 2) / Math.tan(sceneFovY / 2));

export const liftCamera = (
  camera: OrbitCamera,
  distance: number,
): OrbitCamera => ({
  ...camera,
  target: add(camera.target, scale(WORLD_UP, distance)),
});

export const moveCamera = (
  camera: OrbitCamera,
  forward: number,
  right: number,
): OrbitCamera => {
  const basis = cameraBasis(camera, 1);
  return {
    ...camera,
    target: add(
      camera.target,
      add(scale(basis.forward, forward), scale(basis.right, right)),
    ),
  };
};

export const panCamera = (
  camera: OrbitCamera,
  deltaNdcX: number,
  deltaNdcY: number,
  aspect: number,
): OrbitCamera => {
  const { right, up, tanHalfFov } = cameraBasis(camera, aspect);
  const halfHeight = camera.radius * tanHalfFov;
  const displacement = add(
    scale(right, -deltaNdcX * halfHeight * aspect),
    scale(up, -deltaNdcY * halfHeight),
  );
  return { ...camera, target: add(camera.target, displacement) };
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
