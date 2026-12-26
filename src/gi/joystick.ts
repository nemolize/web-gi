import type { OrbitCamera } from "@/gi/camera";
import {
  liftCamera,
  lookAroundCamera,
  moveCamera,
  orbitCamera,
  zoomTurnScale,
} from "@/gi/camera";
import type { NavigationMode } from "@/gi/camera-input";

export type StickVector = { readonly x: number; readonly y: number };

export const NEUTRAL_STICK: StickVector = { x: 0, y: 0 };

export const MOVE_UNITS_PER_SECOND = 0.6;
export const LOOK_RADIANS_PER_SECOND = 1.8;
const DEAD_ZONE = 0.08;

export const stickVector = (
  offsetX: number,
  offsetY: number,
  radius: number,
): StickVector => {
  const length = Math.hypot(offsetX, offsetY);
  if (!(radius > 0) || !Number.isFinite(length)) return NEUTRAL_STICK;
  const deflection = Math.min(length / radius, 1);
  if (deflection < DEAD_ZONE) return NEUTRAL_STICK;
  return {
    x: (offsetX / length) * deflection,
    y: (offsetY / length) * deflection,
  };
};

export const applyMoveStick = (
  camera: OrbitCamera,
  stick: StickVector,
  seconds: number,
): OrbitCamera =>
  moveCamera(
    camera,
    -stick.y * MOVE_UNITS_PER_SECOND * seconds,
    stick.x * MOVE_UNITS_PER_SECOND * seconds,
  );

export const applyLookStick = (
  camera: OrbitCamera,
  stick: StickVector,
  seconds: number,
  mode: NavigationMode,
  sceneFovY: number,
): OrbitCamera => {
  const turn = mode === "look-around" ? lookAroundCamera : orbitCamera;
  const angle =
    LOOK_RADIANS_PER_SECOND * seconds * zoomTurnScale(camera, sceneFovY);
  return turn(camera, -stick.x * angle, stick.y * angle);
};

export const applyLift = (
  camera: OrbitCamera,
  direction: number,
  seconds: number,
): OrbitCamera =>
  liftCamera(camera, direction * MOVE_UNITS_PER_SECOND * seconds);
