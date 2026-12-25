import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { OrbitCamera } from "@/gi/camera";
import { reproFromSearch, reproUrl } from "@/gi/repro";
import type { SelectableScene } from "@/gi/scene";
import {
  isBenchmarkLink,
  type RenderSettings,
  sanitizedRenderQueryParams,
} from "@/gi/settings";

// Safari throws past 100 history writes in 30 seconds.
const ADDRESS_SYNC_INTERVAL_MS = 500;

export const useReproductionLink = (
  canvasRef: RefObject<HTMLCanvasElement | null>,
  settingsRef: RefObject<RenderSettings>,
  cameraRef: RefObject<OrbitCamera>,
  rendererRef: RefObject<object | null>,
  running: boolean,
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

  // A renderer that failed to start must not rewrite the link it was given.
  useEffect(() => {
    if (!running) return;
    const given = sanitizedRenderQueryParams(window.location.search);
    // A benchmark reads its parameters back from the address while it runs.
    if (isBenchmarkLink(given)) return;
    const interval = window.setInterval(() => {
      const url = reproductionUrl();
      if (url !== null && url !== window.location.href)
        window.history.replaceState(window.history.state, "", url);
    }, ADDRESS_SYNC_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
    };
  }, [reproductionUrl, running]);

  return { takeLinkedCamera, dropLinkedCamera, reproductionUrl };
};
