import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import type { OrbitCamera } from "@/gi/camera";
import type { NavigationMode, PinchMode } from "@/gi/camera-input";
import { bindCameraInput } from "@/gi/camera-input";

export const useCameraNavigation = (
  canvasRef: RefObject<HTMLCanvasElement | null>,
  updateCamera: (transform: (camera: OrbitCamera) => OrbitCamera) => void,
  getSceneFovY: () => number,
): {
  readonly navigationMode: NavigationMode;
  readonly setNavigationMode: (mode: NavigationMode) => void;
  readonly pinchMode: PinchMode;
  readonly setPinchMode: (mode: PinchMode) => void;
} => {
  const [navigationMode, setNavigationMode] = useState<NavigationMode>("orbit");
  const navigationModeRef = useRef<NavigationMode>(navigationMode);

  const [pinchMode, setPinchMode] = useState<PinchMode>("move");
  const pinchModeRef = useRef<PinchMode>(pinchMode);

  useEffect(() => {
    navigationModeRef.current = navigationMode;
    pinchModeRef.current = pinchMode;
  }, [navigationMode, pinchMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    return bindCameraInput(canvas, updateCamera, () => ({
      navigationMode: navigationModeRef.current,
      pinchMode: pinchModeRef.current,
      sceneFovY: getSceneFovY(),
    }));
  }, [canvasRef, updateCamera, getSceneFovY]);

  return { navigationMode, setNavigationMode, pinchMode, setPinchMode };
};
