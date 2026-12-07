import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import type { OrbitCamera } from "@/gi/camera";
import type { NavigationMode } from "@/gi/camera-input";
import { bindCameraInput } from "@/gi/camera-input";

export const useCameraNavigation = (
  canvasRef: RefObject<HTMLCanvasElement | null>,
  updateCamera: (transform: (camera: OrbitCamera) => OrbitCamera) => void,
): {
  readonly navigationMode: NavigationMode;
  readonly setNavigationMode: (mode: NavigationMode) => void;
} => {
  const [navigationMode, setNavigationMode] = useState<NavigationMode>("orbit");
  const navigationModeRef = useRef<NavigationMode>(navigationMode);

  useEffect(() => {
    navigationModeRef.current = navigationMode;
  }, [navigationMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    return bindCameraInput(
      canvas,
      updateCamera,
      () => navigationModeRef.current,
    );
  }, [canvasRef, updateCamera]);

  return { navigationMode, setNavigationMode };
};
