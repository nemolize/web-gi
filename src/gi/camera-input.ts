import type { OrbitCamera } from "@/gi/camera";
import {
  lookAroundCamera,
  orbitCamera,
  panCamera,
  travelCamera,
  zoomCamera,
  zoomTurnScale,
} from "@/gi/camera";

export const NAVIGATION_MODES = ["orbit", "look-around"] as const;
export type NavigationMode = (typeof NAVIGATION_MODES)[number];

export const PINCH_MODES = ["move", "zoom"] as const;
export type PinchMode = (typeof PINCH_MODES)[number];

export type CameraInputSettings = {
  readonly navigationMode: NavigationMode;
  readonly pinchMode: PinchMode;
  readonly sceneFovY: number;
};

const TURN_SPEED = 0.005;
const TRAVEL_SPEED = 0.0015;

export const bindCameraInput = (
  canvas: HTMLCanvasElement,
  updateCamera: (transform: (camera: OrbitCamera) => OrbitCamera) => void,
  getSettings: () => CameraInputSettings,
): (() => void) => {
  const dolly = (camera: OrbitCamera, factor: number): OrbitCamera =>
    getSettings().pinchMode === "zoom"
      ? zoomCamera(camera, factor)
      : travelCamera(camera, factor);
  const pointers = new Map<number, PointerEvent>();
  const readGesture = () => {
    const [first, second] = pointers.values();
    if (!first || !second) return null;
    return {
      x: (first.clientX + second.clientX) / 2,
      y: (first.clientY + second.clientY) / 2,
      span: Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      ),
    };
  };
  let previousGesture: ReturnType<typeof readGesture> = null;
  let gestureFrame: number | null = null;

  const applyGesture = (): void => {
    gestureFrame = null;
    const previous = previousGesture;
    const current = readGesture();
    previousGesture = current;
    if (!previous || !current) return;

    const dx = current.x - previous.x;
    const dy = current.y - previous.y;
    const factor =
      previous.span > 0 && current.span > 0 ? previous.span / current.span : 1;
    if (dx === 0 && dy === 0 && factor === 1) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;

    updateCamera((camera) => {
      const moved = dolly(camera, factor);
      return dx === 0 && dy === 0
        ? moved
        : panCamera(
            moved,
            (2 * dx) / width,
            (-2 * dy) / height,
            width / height,
          );
    });
  };

  const onPointerDown = (event: PointerEvent): void => {
    const [first] = pointers.values();
    if (
      pointers.size >= 2 ||
      (first &&
        (first.pointerType !== "touch" || event.pointerType !== "touch"))
    ) {
      return;
    }
    pointers.set(event.pointerId, event);
    previousGesture = readGesture();
    canvas.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent): void => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    pointers.set(event.pointerId, event);
    if (pointers.size === 2) {
      // Sample both contacts together so their separate events don't produce transient travel.
      gestureFrame ??= requestAnimationFrame(applyGesture);
      return;
    }
    const dx = event.clientX - previous.clientX;
    const dy = event.clientY - previous.clientY;
    const { navigationMode, sceneFovY } = getSettings();
    const turn =
      navigationMode === "look-around" ? lookAroundCamera : orbitCamera;
    updateCamera((camera) => {
      const speed = TURN_SPEED * zoomTurnScale(camera, sceneFovY);
      return turn(camera, -dx * speed, dy * speed);
    });
  };
  const onPointerUp = (event: PointerEvent): void => {
    if (!pointers.has(event.pointerId)) return;
    if (gestureFrame !== null) {
      cancelAnimationFrame(gestureFrame);
      applyGesture();
    }
    pointers.delete(event.pointerId);
    previousGesture = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    updateCamera((camera) =>
      dolly(camera, Math.exp(event.deltaY * TRAVEL_SPEED)),
    );
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("lostpointercapture", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    if (gestureFrame !== null) cancelAnimationFrame(gestureFrame);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("lostpointercapture", onPointerUp);
    canvas.removeEventListener("wheel", onWheel);
  };
};
