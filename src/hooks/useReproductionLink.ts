import type { RefObject } from "react";
import { useCallback, useRef, useState } from "react";

import type { OrbitCamera } from "@/gi/camera";
import { reproFromSearch, reproUrl } from "@/gi/repro";
import type { SelectableScene } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";

export const useReproductionLink = (
  canvasRef: RefObject<HTMLCanvasElement | null>,
  settingsRef: RefObject<RenderSettings>,
  cameraRef: RefObject<OrbitCamera>,
  rendererRef: RefObject<object | null>,
) => {
  const [link] = useState(() => reproFromSearch(window.location.search));
  // Held until its scene is installed, which would otherwise reframe over it.
  const linkedCameraRef = useRef(link?.camera ?? null);
  const framedSceneRef = useRef<SelectableScene | null>(null);

  /** Call every frame; returns the linked camera once, when it is due. */
  const takeLinkedCamera = useCallback(
    (installedScene: SelectableScene): OrbitCamera | null => {
      framedSceneRef.current = installedScene;
      const linked = linkedCameraRef.current;
      if (linked === null || installedScene !== settingsRef.current.scene)
        return null;
      linkedCameraRef.current = null;
      return linked;
    },
    [settingsRef],
  );

  const dropLinkedCamera = useCallback((): void => {
    linkedCameraRef.current = null;
  }, []);

  const reproductionUrl = useCallback((): string | null => {
    const settings = settingsRef.current;
    const camera =
      linkedCameraRef.current ??
      (framedSceneRef.current === settings.scene ? cameraRef.current : null);
    // A renderer that never ran has no framing to record, only settings.
    if (camera === null && rendererRef.current !== null) return null;
    const canvas = canvasRef.current;
    return reproUrl(
      window.location,
      settings,
      camera,
      canvas === null
        ? null
        : {
            width: canvas.clientWidth,
            height: canvas.clientHeight,
            devicePixelRatio: window.devicePixelRatio,
          },
    );
  }, [cameraRef, canvasRef, rendererRef, settingsRef]);

  return { takeLinkedCamera, dropLinkedCamera, reproductionUrl };
};
